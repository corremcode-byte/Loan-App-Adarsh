/**
 * Multi-org P5: every application stored before orgs existed came through
 * Correm's apply link, so it gets Correm's orgUid. Only applications without
 * an orgUid are touched; nothing else changes.
 *
 *   node scripts/backfillOrgUid.mjs            dry run: how many would change
 *   node scripts/backfillOrgUid.mjs --apply    sets orgUid on them
 *
 * Reads MONGODB_URI like the app (.env.local / .env). Back up the database
 * first (MULTI_ORG_PLAN.md, P5 runbook). Idempotent: a second run finds
 * nothing to do.
 */
import nextEnv from '@next/env';
import mongoose from 'mongoose';

const CORREM_ORG_UID = '0578570a-d049-4f4a-99b4-d1b3dea67e20'; // src/lib/orgIds.ts

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/loan-app');
  const applications = mongoose.connection.db.collection('applications');
  const missing = { $or: [{ orgUid: { $exists: false } }, { orgUid: null }, { orgUid: '' }] };
  const n = await applications.countDocuments(missing);
  console.log(`Applications: ${await applications.countDocuments()}; without an org: ${n}`);
  if (!n) console.log('Nothing to do.');
  else if (!apply) console.log(`Dry run: would set orgUid = Correm (${CORREM_ORG_UID}) on ${n}. Add --apply.`);
  else console.log(`Set orgUid = Correm on ${(await applications.updateMany(missing, { $set: { orgUid: CORREM_ORG_UID } })).modifiedCount}.`);
  await mongoose.disconnect();
}

main().catch((err) => { console.error('backfill failed:', err instanceof Error ? err.message : err); process.exit(1); });
