/**
 * Undo of 001_suite_collections.mjs (owner's OK only): drops suite_sessions and suite_sso_states (everyone signed in
 * through the suite is signed out) and the orgs.suiteOrgId_1 index. The orgs' suiteOrgId values stay (use
 * map_suite_orgs.mjs --unmap to remove them). Suite sign-in then answers 503; the public pages do not change.
 *
 *   docker compose -p correm-los exec los-app node scripts/suite/001_suite_collections.down.mjs [--apply]
 */
import mongoose from 'mongoose';

const apply = process.argv.includes('--apply');

async function main() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/loan-app');
  const db = mongoose.connection.db;
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  const orgIdx = names.has('orgs') ? (await db.collection('orgs').indexes()).map((i) => i.name) : [];
  console.log(`${apply ? 'Applying' : 'Dry run'}: drop ${['suite_sessions', 'suite_sso_states'].filter((n) => names.has(n)).join(', ') || '(no suite collections)'}${orgIdx.includes('suiteOrgId_1') ? ', index orgs.suiteOrgId_1' : ''}`);
  if (apply) {
    for (const n of ['suite_sessions', 'suite_sso_states']) if (names.has(n)) await db.collection(n).drop();
    if (orgIdx.includes('suiteOrgId_1')) await db.collection('orgs').dropIndex('suiteOrgId_1');
    console.log('Done.');
  }
  await mongoose.disconnect();
}

main().catch((err) => { console.error('001 down failed:', err instanceof Error ? err.message : err); process.exit(1); });
