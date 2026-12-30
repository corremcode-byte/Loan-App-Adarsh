/**
 * Links existing LOS orgs (from the Correm Console) to Correm Suite organisations, BEFORE suite mode goes live, so their
 * staff land in their own org on the first suite sign-in. NEVER guesses by name: only what the mapping file says.
 * Dry run by default; prints org slugs, suite org ids and counts only (no borrower data).
 *
 *   node scripts/suite/map_suite_orgs.mjs --map <file.json>                              dry run
 *   node scripts/suite/map_suite_orgs.mjs --map <file.json> --apply --i-have-backup      sets orgs.suiteOrgId
 *   node scripts/suite/map_suite_orgs.mjs --map <file.json> --unmap [--apply --i-have-backup]   undo for those orgs
 *
 * <file.json> (written by hand from the owner's decision, 18 Dec: Console "Correm" = suite Org 15, every other Console
 * org = its own NEW suite org of the same name, created in the suite first):
 *   [ { "orgUid": "0578570a-d049-4f4a-99b4-d1b3dea67e20", "slug": "correm", "suiteOrgId": 15 },
 *     { "orgUid": "<console org uuid>", "slug": "<its slug>", "suiteOrgId": <new suite org id> } ]
 * Each entry names the Console org by orgUid and/or slug; when both are given they must be the same org.
 * Checks: every org exists (the home org Correm may exist only as the built-in record: it is created then), every
 * suiteOrgId is a positive integer used once, no other LOS org already has it, an org is not mapped twice.
 * Needs scripts/suite/001_suite_collections.mjs --apply first (the unique index). Back up first (deploy/backup.sh).
 */
import fs from 'fs';
import mongoose from 'mongoose';

const CORREM_ORG_UID = '0578570a-d049-4f4a-99b4-d1b3dea67e20'; // src/lib/orgIds.ts
const HOME = (process.env.HOME_ORG_SLUG || process.env.DEFAULT_ORG_SLUG || 'correm').trim().toLowerCase();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const unmap = args.includes('--unmap');
const file = args.includes('--map') ? args[args.indexOf('--map') + 1] : null;

function fail(msg) { console.error(`map_suite_orgs: ${msg}`); process.exit(2); }

async function main() {
  if (!file || file.startsWith('--')) fail('--map <file.json> is required');
  if (apply && !args.includes('--i-have-backup')) fail('--apply needs --i-have-backup (take deploy/backup.sh first)');
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(map) || !map.length) fail('the map must be a non-empty JSON list');
  const ids = new Set();
  for (const m of map) {
    const uid = typeof m?.orgUid === 'string' ? m.orgUid.trim().toLowerCase() : null;
    const slug = typeof m?.slug === 'string' ? m.slug.trim().toLowerCase() : null;
    if ((!uid && !slug) || (uid && !UUID.test(uid))) fail(`entry needs a valid orgUid and/or slug: ${JSON.stringify(m)}`);
    if (!Number.isSafeInteger(m?.suiteOrgId) || m.suiteOrgId <= 0) fail(`suiteOrgId must be a positive integer: ${JSON.stringify(m)}`);
    if (ids.has(m.suiteOrgId)) fail(`suiteOrgId ${m.suiteOrgId} is used twice in the map`);
    ids.add(m.suiteOrgId);
    m.orgUid = uid; m.slug = slug;
  }
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/loan-app');
  const db = mongoose.connection.db;
  const orgs = db.collection('orgs');
  if (!(await orgs.indexes().catch(() => [])).some((i) => i.name === 'suiteOrgId_1')) fail('run scripts/suite/001_suite_collections.mjs --apply first');

  const plan = [];
  const seenOrgs = new Set();
  for (const m of map) {
    const byUid = m.orgUid ? await orgs.findOne({ _id: m.orgUid }, { projection: { slug: 1, suiteOrgId: 1, status: 1 } }) : null;
    const bySlug = m.slug ? await orgs.findOne({ slug: m.slug }, { projection: { slug: 1, suiteOrgId: 1, status: 1 } }) : null;
    if (m.orgUid && m.slug && byUid && bySlug && String(byUid._id) !== String(bySlug._id)) fail(`orgUid ${m.orgUid} and slug ${m.slug} are different orgs`);
    let org = byUid ?? bySlug;
    let builtIn = false;
    if (!org) {
      const isHome = (m.orgUid ?? CORREM_ORG_UID) === CORREM_ORG_UID && (m.slug ?? HOME) === HOME;
      if (!isHome) fail(`no LOS org for ${m.orgUid ?? ''} ${m.slug ?? ''}`.trim());
      org = { _id: CORREM_ORG_UID, slug: HOME, status: 'active' };
      builtIn = true;
    }
    if (m.orgUid && String(org._id) !== m.orgUid) fail(`slug ${m.slug} belongs to another orgUid than the map says`);
    if (seenOrgs.has(String(org._id))) fail(`LOS org ${org.slug} is mapped twice`);
    seenOrgs.add(String(org._id));
    const taken = await orgs.findOne({ suiteOrgId: m.suiteOrgId, _id: { $ne: org._id } }, { projection: { slug: 1 } });
    if (!unmap && taken) fail(`suite org ${m.suiteOrgId} is already linked to ${taken.slug}`);
    if (!unmap && org.suiteOrgId && org.suiteOrgId !== m.suiteOrgId) fail(`${org.slug} is already linked to suite org ${org.suiteOrgId}; unmap it first`);
    const apps = await db.collection('applications').countDocuments({ orgUid: String(org._id) });
    plan.push({ id: org._id, slug: org.slug, suiteOrgId: m.suiteOrgId, now: org.suiteOrgId ?? null, builtIn, apps, status: builtIn ? 'built-in' : org.status });
  }
  for (const p of plan) {
    console.log(`${unmap ? 'unlink' : 'link'} ${p.slug} (${p.status}, ${p.apps} applications) ${unmap ? 'from' : '->'} suite org ${p.suiteOrgId}`
      + `${p.now ? ` [now ${p.now}]` : ''}${p.builtIn ? ' [home org record will be created]' : ''}`);
  }
  const unlinked = await orgs.countDocuments({ _id: { $nin: plan.map((p) => p.id) }, suiteOrgId: { $exists: false } });
  console.log(`LOS orgs not in the map and not linked: ${unlinked} (their staff cannot sign in; map them or turn their link off)`);
  if (!apply) { console.log('Dry run: nothing changed. Add --apply --i-have-backup.'); await mongoose.disconnect(); return; }
  let changed = 0;
  for (const p of plan) {
    if (unmap) changed += (await orgs.updateOne({ _id: p.id, suiteOrgId: p.suiteOrgId }, { $unset: { suiteOrgId: 1 } })).modifiedCount;
    else if (!p.builtIn) changed += (await orgs.updateOne({ _id: p.id }, { $set: { suiteOrgId: p.suiteOrgId } })).modifiedCount;
    else {
      const now = new Date();
      await orgs.insertOne({ _id: p.id, slug: p.slug, name: 'Correm', status: 'active', apps: { los: true, crm: true, lms: true }, limits: {}, storage: { blocked: false }, suiteOrgId: p.suiteOrgId, createdAt: now, updatedAt: now });
      changed++;
    }
  }
  console.log(`Done: ${changed} org(s) changed.`);
  await mongoose.disconnect();
}

main().catch((err) => { console.error('map_suite_orgs failed:', err instanceof Error ? err.message : err); process.exit(1); });
