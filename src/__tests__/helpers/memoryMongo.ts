/**
 * A throwaway in-memory MongoDB for jest (mongodb-memory-server), so tests never
 * touch .env.local's database. Sets MONGODB_URI before the app's modules load:
 * require src/lib/mongodb (and anything importing it) only after start().
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

let server: MongoMemoryServer | null = null;

export async function startMemoryMongo(): Promise<string> {
  server = await MongoMemoryServer.create();
  const uri = server.getUri('los-test');
  process.env.MONGODB_URI = uri;
  return uri;
}

export async function stopMemoryMongo(): Promise<void> {
  await mongoose.disconnect();
  if (server) await server.stop();
  server = null;
  const cache = (global as unknown as { mongooseCache?: { conn: unknown; promise: unknown } }).mongooseCache;
  if (cache) {
    cache.conn = null;
    cache.promise = null;
  }
}
