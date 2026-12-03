/**
 * A throwaway MongoDB database for jest, so tests never touch .env.local's
 * database. Sets MONGODB_URI before the app's modules load: require
 * src/lib/mongodb (and anything importing it) only after start().
 *
 * Default: an in-memory server (mongodb-memory-server).
 * LOS_TEST_MONGO_URL (e.g. mongodb://127.0.0.1:27017): use that running server
 * instead, with a new database los_test_<random> per test file, dropped at the
 * end. For machines where starting a mongod is too slow. Only databases named
 * los_test_* are ever dropped.
 */
import crypto from 'crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

let server: MongoMemoryServer | null = null;
let sharedDbName: string | null = null;

export async function startMemoryMongo(): Promise<string> {
  const shared = process.env.LOS_TEST_MONGO_URL?.trim().replace(/\/+$/, '');
  if (shared) {
    sharedDbName = `los_test_${crypto.randomBytes(5).toString('hex')}`;
    const url = new URL(shared);
    url.pathname = `/${sharedDbName}`;
    process.env.MONGODB_URI = url.toString();
    return process.env.MONGODB_URI;
  }
  // MONGOMS_LAUNCH_TIMEOUT_MS: for a slow disk, where mongod takes longer than the default 10 s to start.
  const launchTimeout = Number(process.env.MONGOMS_LAUNCH_TIMEOUT_MS) || undefined;
  server = await MongoMemoryServer.create(launchTimeout ? { instance: { launchTimeout } } : undefined);
  const uri = server.getUri('los-test');
  process.env.MONGODB_URI = uri;
  return uri;
}

export async function stopMemoryMongo(): Promise<void> {
  await mongoose.disconnect();
  if (sharedDbName && /^los_test_[0-9a-f]{10}$/.test(sharedDbName)) {
    // A separate connection: the app's may already be closed by the test.
    const conn = await mongoose.createConnection(process.env.MONGODB_URI as string).asPromise();
    await conn.dropDatabase();
    await conn.close();
  }
  sharedDbName = null;
  if (server) await server.stop();
  server = null;
  const cache = (global as unknown as { mongooseCache?: { conn: unknown; promise: unknown } }).mongooseCache;
  if (cache) {
    cache.conn = null;
    cache.promise = null;
  }
}
