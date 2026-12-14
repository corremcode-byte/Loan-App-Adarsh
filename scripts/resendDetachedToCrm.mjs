/**
 * Backfill, LOS side, for the CRM intake fix of 14 Dec 2026 (CRM
 * docs/EXTERNAL_INTAKE.md section 7a, v7). Until then a second application
 * from the same applicant (a Home Loan, then a Bike Loan) was attached by the
 * CRM to the applicant's open lead: LOS shows it "sent", with the OTHER
 * application's crmLeadId, and the CRM has no lead for it.
 *
 * Order: first the CRM (backend/services/lead: scripts/detachLosAliases.js
 * --apply --ids-out <file>), then this script with that file. The CRM must
 * already run v7, or the resend is attached again.
 *
 *   node scripts/resendDetachedToCrm.mjs --find
 *       read only: applications that share a crmLeadId with another one
 *       (a cross-check; the CRM's list is the authoritative one)
 *   node scripts/resendDetachedToCrm.mjs --ids-file <file>
 *       dry run: what would be resent, per application
 *   node scripts/resendDetachedToCrm.mjs --ids-file <file> --apply
 *       writes <file>.los-backup.json first (the CRM fields as they are), then
 *       puts each listed application (only if it is "sent") back to "pending",
 *       so the CRM retry cron sends it again and gets its own lead. Its
 *       documents that LOS still holds go back to "pending" too; documents
 *       whose file LOS already deleted stay "sent" (their copy is on the other
 *       lead in the CRM: staff copy them over by hand) and are counted.
 *   node scripts/resendDetachedToCrm.mjs --restore <file>.los-backup.json
 *       undo, for applications NOT yet resent (still pending/failed): puts back
 *       the CRM fields from the backup. One already resent keeps its own lead.
 *
 * Reads MONGODB_URI like the app (.env.local / .env); refuses to run without it.
 * Never prints applicant data: ids, statuses and counts only. Idempotent: an
 * application already back to "pending" or resent is skipped.
 */
import fs from 'node:fs';
import nextEnv from '@next/env';
import mongoose from 'mongoose';

nextEnv.loadEnvConfig(process.cwd());

const argValue = (name) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : process.argv[at + 1];
};

function readIds(file) {
  const ids = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const bad = ids.filter((id) => !mongoose.isValidObjectId(id));
  if (bad.length) throw new Error(`${bad.length} line(s) in ${file} are not LOS application ids`);
  return [...new Set(ids)];
}

async function find(applications) {
  const groups = await applications.aggregate([
    { $match: { crmSyncStatus: 'sent', crmLeadId: { $nin: [null, ''] } } },
    { $group: { _id: { org: '$orgUid', lead: '$crmLeadId' }, apps: { $push: { id: '$_id', createdAt: '$createdAt' } }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
  ]).toArray();
  console.log(`${groups.length} CRM lead(s) that more than one LOS application points at:`);
  for (const g of groups) {
    const apps = g.apps.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    console.log(`  lead ${g._id.lead} (org ${g._id.org || '-'}): ${apps.map((a) => `${a.id} ${new Date(a.createdAt).toISOString()}`).join(', ')}`);
  }
  console.log('Read only. The CRM script lists exactly which of them were attached (scripts/detachLosAliases.js).');
}

async function resend(applications, file, apply) {
  const ids = readIds(file);
  const docs = await applications.find(
    { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } },
    { projection: { crmSyncStatus: 1, crmLeadId: 1, crmSyncAttempts: 1, crmSyncedAt: 1, orgUid: 1, 'documents._id': 1, 'documents.kind': 1, 'documents.crmSyncStatus': 1, 'documents.crmDocumentId': 1, 'documents.crmSyncAttempts': 1, 'documents.fileDeletedAt': 1 } }
  ).toArray();
  const byId = new Map(docs.map((d) => [String(d._id), d]));

  const todo = [];
  for (const id of ids) {
    const app = byId.get(id);
    if (!app) { console.log(`  ${id}: not in LOS, skipped`); continue; }
    if (app.crmSyncStatus !== 'sent') { console.log(`  ${id}: ${app.crmSyncStatus}, not "sent": skipped (already pending or failed)`); continue; }
    const docsHeld = (app.documents || []).filter((d) => !d.fileDeletedAt).length;
    const docsGone = (app.documents || []).length - docsHeld;
    console.log(`  ${id}: sent to lead ${app.crmLeadId} -> will be resent; documents: ${docsHeld} resent, ${docsGone} no longer held by LOS`);
    todo.push(app);
  }
  if (!apply) {
    console.log(`Dry run: ${todo.length} application(s) would be resent. Add --apply.`);
    return;
  }
  if (!todo.length) { console.log('Nothing to resend.'); return; }

  const backupFile = `${file}.los-backup.json`;
  fs.writeFileSync(backupFile, JSON.stringify(todo, null, 2), { flag: 'wx', mode: 0o600 });

  const now = new Date();
  let resent = 0;
  let docsResent = 0;
  let docsGone = 0;
  for (const app of todo) {
    const r = await applications.updateOne(
      { _id: app._id, crmSyncStatus: 'sent', crmLeadId: app.crmLeadId },
      {
        $set: {
          crmSyncStatus: 'pending', crmLeadId: null, crmSyncAttempts: 0, crmLastError: '', crmRetryable: true,
          crmValidationErrors: null, crmNextAttemptAt: null, crmSyncLockedUntil: null, crmSyncedAt: null,
          crmDetachedFromLeadId: app.crmLeadId, crmDetachedAt: now,
        },
      }
    );
    if (!r.modifiedCount) { console.log(`  ${app._id}: changed meanwhile, skipped`); continue; }
    resent += 1;
    for (const d of app.documents || []) {
      if (d.fileDeletedAt) { docsGone += 1; continue; }
      await applications.updateOne(
        { _id: app._id, 'documents._id': d._id },
        {
          $set: {
            'documents.$.crmSyncStatus': 'pending', 'documents.$.crmSyncAttempts': 0, 'documents.$.crmLastError': '',
            'documents.$.crmRetryable': true, 'documents.$.crmNextAttemptAt': null, 'documents.$.crmSyncLockedUntil': null,
            'documents.$.crmDocumentId': null, 'documents.$.crmSyncedAt': null,
          },
        }
      );
      docsResent += 1;
    }
  }
  console.log(`Put ${resent} application(s) back to pending (${docsResent} document(s) with them; ${docsGone} document(s) no longer held by LOS stay on the other CRM lead). Backup: ${backupFile}.`);
  console.log('The CRM retry cron sends them on its next run (or call POST /api/integrations/crm/retry with the cron secret).');
}

async function restore(applications, file) {
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  const day = (v) => (v ? new Date(v) : null);
  let restored = 0;
  let skipped = 0;
  for (const app of rows) {
    const _id = new mongoose.Types.ObjectId(String(app._id));
    const r = await applications.updateOne(
      { _id, crmSyncStatus: { $in: ['pending', 'failed'] }, crmDetachedFromLeadId: app.crmLeadId },
      {
        $set: { crmSyncStatus: 'sent', crmLeadId: app.crmLeadId, crmSyncAttempts: app.crmSyncAttempts || 0, crmSyncedAt: day(app.crmSyncedAt), crmNextAttemptAt: null, crmSyncLockedUntil: null },
        $unset: { crmDetachedFromLeadId: '', crmDetachedAt: '' },
      }
    );
    if (!r.modifiedCount) { skipped += 1; console.log(`  ${app._id}: already resent (or changed), not restored`); continue; }
    restored += 1;
    for (const d of app.documents || []) {
      await applications.updateOne(
        { _id, 'documents._id': new mongoose.Types.ObjectId(String(d._id)) },
        { $set: { 'documents.$.crmSyncStatus': d.crmSyncStatus, 'documents.$.crmDocumentId': d.crmDocumentId ?? null, 'documents.$.crmSyncAttempts': d.crmSyncAttempts || 0 } }
      );
    }
  }
  console.log(`Restored ${restored} application(s); ${skipped} skipped.`);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  const file = argValue('--ids-file');
  const restoreFile = argValue('--restore');
  const apply = process.argv.includes('--apply');
  if (!process.argv.includes('--find') && !file && !restoreFile) throw new Error('Use --find, --ids-file <file> [--apply], or --restore <backup>');
  if (restoreFile && !fs.existsSync(restoreFile)) throw new Error(`${restoreFile} not found`);
  if (file && !fs.existsSync(file)) throw new Error(`${file} not found`);
  if (file && apply && fs.existsSync(`${file}.los-backup.json`)) throw new Error(`${file}.los-backup.json exists already: this list was applied before`);

  await mongoose.connect(uri);
  try {
    const applications = mongoose.connection.db.collection('applications');
    if (process.argv.includes('--find')) await find(applications);
    if (file) await resend(applications, file, apply);
    if (restoreFile) await restore(applications, restoreFile);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => { console.error('resend failed:', err instanceof Error ? err.message : err); process.exit(1); });
