/**
 * Suite mode, database step 001 (src/lib/suite/store.ts). Run ONLY after the owner's OK, after a backup
 * (deploy/backup.sh). Creates, and changes nothing else:
 *   - collection suite_sessions:   TTL index expiresAt, indexes suiteUserId, suiteOrgId
 *   - collection suite_sso_states: TTL index expiresAt
 *   - orgs: unique index suiteOrgId_1, partial (only orgs that have a suiteOrgId), so existing orgs are untouched
 * Idempotent. Undo: 001_suite_collections.down.mjs.
 *
 *   docker compose -p correm-los exec los-app node scripts/suite/001_suite_collections.mjs            dry run
 *   docker compose -p correm-los exec los-app node scripts/suite/001_suite_collections.mjs --apply
 */
import mongoose from 'mongoose';

const apply = process.argv.includes('--apply');

async function main() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/loan-app');
  const db = mongoose.connection.db;
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  const orgIdx = names.has('orgs') ? (await db.collection('orgs').indexes()).map((i) => i.name) : [];
  const todo = [];
  if (!names.has('suite_sessions')) todo.push('create collection suite_sessions');
  if (!names.has('suite_sso_states')) todo.push('create collection suite_sso_states');
  todo.push('ensure indexes on suite_sessions (expiresAt TTL, suiteUserId, suiteOrgId) and suite_sso_states (expiresAt TTL)');
  if (!orgIdx.includes('suiteOrgId_1')) todo.push('create unique partial index orgs.suiteOrgId_1');
  console.log(`${apply ? 'Applying' : 'Dry run'}:\n - ${todo.join('\n - ')}`);
  if (apply) {
    if (!names.has('suite_sessions')) await db.createCollection('suite_sessions');
    if (!names.has('suite_sso_states')) await db.createCollection('suite_sso_states');
    if (!names.has('orgs')) await db.createCollection('orgs');
    await db.collection('suite_sessions').createIndexes([
      { key: { expiresAt: 1 }, name: 'expiresAt_ttl', expireAfterSeconds: 0 },
      { key: { suiteUserId: 1 }, name: 'suiteUserId_1' },
      { key: { suiteOrgId: 1 }, name: 'suiteOrgId_1' },
    ]);
    await db.collection('suite_sso_states').createIndex({ expiresAt: 1 }, { name: 'expiresAt_ttl', expireAfterSeconds: 0 });
    await db.collection('orgs').createIndex({ suiteOrgId: 1 }, { name: 'suiteOrgId_1', unique: true, partialFilterExpression: { suiteOrgId: { $type: 'number' } } });
    console.log('Done.');
  } else {
    console.log('Nothing changed. Add --apply.');
  }
  await mongoose.disconnect();
}

main().catch((err) => { console.error('001 failed:', err instanceof Error ? err.message : err); process.exit(1); });
