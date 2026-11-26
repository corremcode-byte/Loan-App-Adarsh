/**
 * Guard for actions that write somewhere they shouldn't by accident: the seed
 * scripts (they create admin users) and the CRM push (it creates CRM leads).
 *
 * Outside production, these refuse to run when MONGODB_URI points at a remote
 * host (for example an Atlas cluster), unless ALLOW_REMOTE_DB=true says that
 * is deliberate. A local database (localhost, 127.0.0.1, ::1) is always fine.
 * In production (NODE_ENV=production) the CRM push always runs: that is its
 * real job. Seeding is never something production should do by accident, so it
 * is not given the production pass.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** The host names in a mongodb:// or mongodb+srv:// URI (credentials and options ignored). */
export function mongoHosts(uri: string): string[] {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i.exec(uri.trim());
  if (!m) return [];
  return m[1].split(',').map((h) => h.trim().toLowerCase().replace(/:\d+$/, '')).filter(Boolean);
}

/** True when any host in the URI is not this machine. An unparseable URI counts as remote. */
export function isRemoteMongoUri(uri: string): boolean {
  const hosts = mongoHosts(uri);
  return hosts.length === 0 || hosts.some((h) => !LOCAL_HOSTS.has(h));
}

export type GuardedAction = 'seed' | 'crm-push';

export interface GuardDecision {
  allowed: boolean;
  reason: string;
}

export function checkDbGuard(action: GuardedAction, env: NodeJS.ProcessEnv = process.env): GuardDecision {
  const uri = env.MONGODB_URI || 'mongodb://localhost:27017/loan-app';
  if (!isRemoteMongoUri(uri)) return { allowed: true, reason: 'local database' };
  if (action === 'crm-push' && env.NODE_ENV === 'production') return { allowed: true, reason: 'production' };
  if (env.ALLOW_REMOTE_DB === 'true') return { allowed: true, reason: 'ALLOW_REMOTE_DB=true' };
  return {
    allowed: false,
    reason: `MONGODB_URI points at a remote database; ${action} is blocked outside production unless ALLOW_REMOTE_DB=true`,
  };
}
