/**
 * Links existing LOS orgs (from the Correm Console) to Correm Suite organisations, BEFORE suite mode goes live, so their
 * staff land in their own org and its applications on first suite sign-in. Dry run by default; prints slugs and ids
 * and counts only (no borrower data).
 *
 *   node scripts/suite/map_suite_orgs.mjs --map <file.json>            dry run: what would be linked, what stays unlinked
 *   node scripts/suite/map_suite_orgs.mjs --map <file.json> --apply    sets orgs.suiteOrgId (backup first; owner's OK)
 *   node scripts/suite/map_suite_orgs.mjs --map <file.json> --unmap [--apply]   undo: removes suiteOrgId of those orgs
 *
 * <file.json>: [{ "slug": "correm", "suiteOrgId": 15 }, ...]  (written by hand from the owner's decision; the home org
 * Correm (slug correm, uuid 0578570a-...) may not exist as a record yet: it is created from the built-in values then.)
 * Checks: every slug exists (or is the home org), every suiteOrgId is a positive integer used once, and no other LOS
 * org already has it. Needs scripts/suite/001_suite_collections.mjs first (the unique index).
 */
import fs from 'fs';
import mongoose from 'mongoose';

const CORREM_ORG_UID = '0578570a-d049-4f4a-99b4-d1b3dea67e20'; // src/lib/orgIds.ts
const HOME = (process.env.HOME_ORG_SLUG || process.env.DEFAULT_ORG_SLUG || 'correm').trim().toLowerCase();
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const unmap = args.includes('--unmap');
const file = args[args.indexOf('--map') + 1];

function fail(msg) { console.error(`map_suite_orgs: ${msg}`); process.exit(2); }

async function main() {
  if (!args.includes('--map') || !file) fail('--map <file.json> is required');
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(map) || !map.length) fail('the map must be a non-empty JSON list');
  const seen = new Set();
  for (const m of map) {
    if (typeof m?.slug !== 'string' || !Number.isSafeInteger(m?.suiteOrgId) || m.suiteOrgId <= 0) fail(`bad entry ${JSON.stringify(m)}`);
    if (seen.has(m.suiteOrgId)) fail(`suiteOrgId ${m.suiteOrgId} is used twice`);
    seen.add(m.suiteOrgId);
  }
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/loan-app');
  const db = mongoose.connection.db;
  const orgs = db.collection('orgs');
  if (!(await orgs.indexes().catch(() => [])).some((i) => i.name === 'suiteOrgId_1')) fail('run scripts/suite/001_suite_collections.mjs --apply first');
  const plan = [];
  for (const m of map) {
    const slug = m.slug.trim().toLowerCase();
    const org = await orgs.findOne({ slug }, { projection: { _id: 1, slug: 1, suiteOrgId: 1, status: 1 } });
    if (!org && slug !== HOME) fail(`no LOS org with slug ${slug}`);
    const id = org?._id ?? CORREM_ORG_UID;
    const taken = await orgs.findOne({ suiteOrgId: m.suiteOrgId, _id: { $ne: id } }, { projection: { slug: 1 } });
    if (!unmap && taken) fail(`suite org ${m.suiteOrgId} is already linked to ${taken.slug}`);
    const apps = await db.collection('applications').countDocuments({ orgUid: id });
    plan.push({ id, slug, suiteOrgId: m.suiteOrgId, now: org?.suiteOrgId ?? null, exists: !!org, apps, status: org?.status ?? 'built-in' });
  }
  for (const p of plan) console.log(`${unmap ? 'unlink' : 'link'} ${p.slug} (${p.status}, ${p.apps} applications) ${unmap ? 'from' : '->'} suite org ${p.suiteOrgId}${p.now ? ` [now ${p.now}]` : ''}${p.exists ? '' : ' [home org record will be created]'}`);
  const unlinked = await orgs.countDocuments({ slug: { $nin: plan.map((p) => p.slug) }, suiteOrgId: { $exists: false } });
  console.log(`LOS orgs not in the map and not linked: ${unlinked} (their staff cannot sign in; decide: map them or turn their link off)`);
  if (!apply) { console.log('Dry run: nothing changed. Add --apply.'); await mongoose.disconnect(); return; }
  for (const p of plan) {
    if (unmap) await orgs.updateOne({ _id: p.id, suiteOrgId: p.suiteOrgId }, { $unset: { suiteOrgId: 1 } });
    else if (p.exists) await orgs.updateOne({ _id: p.id }, { $set: { suiteOrgId: p.suiteOrgId } });
    else {
      const now = new Date();
      await orgs.insertOne({ _id: p.id, slug: p.slug, name: 'Correm', status: 'active', apps: { los: true, crm: true, lms: true }, limits: {}, storage: { blocked: false }, suiteOrgId: p.suiteOrgId, createdAt: now, updatedAt: now });
    }
  }
  console.log('Done.');
  await mongoose.disconnect();
}

main().catch((err) => { console.error('map_suite_orgs failed:', err instanceof Error ? err.message : err); process.exit(1); });
