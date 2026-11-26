/**
 * src/lib/dbGuard.ts: seed and the CRM push refuse a remote MONGODB_URI outside
 * production unless ALLOW_REMOTE_DB=true; the push is always allowed in production.
 */
import { checkDbGuard, isRemoteMongoUri, mongoHosts } from '@/lib/dbGuard';

const ATLAS = 'mongodb://user:pass@ac-x-shard-00-00.abc.mongodb.net:27017,ac-x-shard-00-01.abc.mongodb.net:27017/?ssl=true';
const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe('dbGuard', () => {
  it('reads the hosts of a URI, ignoring credentials and ports', () => {
    expect(mongoHosts(ATLAS)).toEqual(['ac-x-shard-00-00.abc.mongodb.net', 'ac-x-shard-00-01.abc.mongodb.net']);
    expect(mongoHosts('mongodb+srv://u:p@cluster0.abc.mongodb.net/db')).toEqual(['cluster0.abc.mongodb.net']);
  });

  it('local is local; Atlas, SRV and unparseable URIs are remote', () => {
    expect(isRemoteMongoUri('mongodb://localhost:27017/loan-app')).toBe(false);
    expect(isRemoteMongoUri('mongodb://127.0.0.1:58479/los-test')).toBe(false);
    expect(isRemoteMongoUri(ATLAS)).toBe(true);
    expect(isRemoteMongoUri('mongodb+srv://cluster0.abc.mongodb.net/db')).toBe(true);
    expect(isRemoteMongoUri('mongodb://localhost:27017,db.example.com:27017/x')).toBe(true);
    expect(isRemoteMongoUri('not a uri')).toBe(true);
  });

  it('a remote DB in development blocks seed and push, unless ALLOW_REMOTE_DB=true', () => {
    for (const action of ['seed', 'crm-push'] as const) {
      expect(checkDbGuard(action, env({ MONGODB_URI: ATLAS, NODE_ENV: 'development' })).allowed).toBe(false);
      expect(checkDbGuard(action, env({ MONGODB_URI: ATLAS, NODE_ENV: 'development', ALLOW_REMOTE_DB: 'true' })).allowed).toBe(true);
      expect(checkDbGuard(action, env({ MONGODB_URI: ATLAS, ALLOW_REMOTE_DB: 'yes' })).allowed).toBe(false);
      expect(checkDbGuard(action, env({ MONGODB_URI: 'mongodb://localhost:27017/x' })).allowed).toBe(true);
    }
  });

  it('production always pushes, but never seeds a remote DB without the flag', () => {
    expect(checkDbGuard('crm-push', env({ MONGODB_URI: ATLAS, NODE_ENV: 'production' })).allowed).toBe(true);
    expect(checkDbGuard('seed', env({ MONGODB_URI: ATLAS, NODE_ENV: 'production' })).allowed).toBe(false);
  });

  it('no MONGODB_URI means the local default', () => {
    expect(checkDbGuard('seed', env({})).allowed).toBe(true);
  });
});
