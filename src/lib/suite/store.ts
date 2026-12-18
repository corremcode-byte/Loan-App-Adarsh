/**
 * Suite-mode collections (plain MongoDB collections, no mongoose models, so loading this code never creates a
 * collection or an index by itself):
 *
 *   suite_sessions    staff sessions: _id = sha256 of the __Host-sid token, suite person + org, LOS org, role;
 *                     TTL index on expiresAt; indexes on suiteUserId and suiteOrgId (suite events end sessions)
 *   suite_sso_states  one-time SSO states (login-CSRF), TTL index on expiresAt
 *   orgs.suiteOrgId   unique (partial: only orgs that have one)
 *
 * They come only from scripts/suite/001_suite_collections.mjs (down: 001_suite_collections.down.mjs), run by a person
 * after the owner's OK. Until then suiteReady() is false: suite sign-in answers 503 and nothing else changes.
 */
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';

export const SESSIONS = 'suite_sessions';
export const SSO_STATES = 'suite_sso_states';
export const ORG_SUITE_INDEX = 'suiteOrgId_1';

export async function db() {
  await dbConnect();
  const d = mongoose.connection.db;
  if (!d) throw new Error('MongoDB is not connected');
  return d;
}

let ready = false;

/** True once the migration has run (cached after the first yes). */
export async function suiteReady(): Promise<boolean> {
  if (ready) return true;
  try {
    const d = await db();
    const names = new Set((await d.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
    if (!names.has(SESSIONS) || !names.has(SSO_STATES) || !names.has('orgs')) return false;
    const orgIndexes = await d.collection('orgs').indexes();
    ready = orgIndexes.some((i) => i.name === ORG_SUITE_INDEX);
    return ready;
  } catch {
    return false;
  }
}

export const resetSuiteReadyCache = () => { ready = false; };
