/**
 * GET /api/health: is the app up and can it reach MongoDB?
 *
 * Used by Docker's HEALTHCHECK, by correm-deploy after a release (on
 * 127.0.0.1), and by the public check through Nginx. 200 when MongoDB answers
 * a ping, 503 when it doesn't. The body says only ok / down: no host, URI or
 * error text, because this route is public.
 *
 * The ping has its own short timeout, so a dead database fails the check in
 * seconds instead of hanging it (mongoose's server selection waits 30 s).
 */
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';

export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 3000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

async function mongoOk(): Promise<boolean> {
  try {
    await withTimeout(dbConnect(), TIMEOUT_MS);
    const db = mongoose.connection.db;
    if (!db) return false;
    await withTimeout(db.admin().command({ ping: 1 }), TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  const mongo = await mongoOk();
  return NextResponse.json(
    { status: mongo ? 'ok' : 'error', mongo: mongo ? 'ok' : 'down' },
    { status: mongo ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
  );
}
