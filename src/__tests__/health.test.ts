/**
 * GET /api/health: 200 while MongoDB answers, 503 within a few seconds once it
 * is gone, and the body never carries the URI or the error text.
 */
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';

let GET: typeof import('../app/api/health/route').GET;
let uri = '';
let stopped = false;

beforeAll(async () => {
  uri = await startMemoryMongo();
  ({ GET } = await import('../app/api/health/route'));
}, 120_000);

afterAll(async () => {
  if (!stopped) await stopMemoryMongo();
}, 60_000);

it('200 and mongo ok while the database answers', async () => {
  const res = await GET();
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ status: 'ok', mongo: 'ok' });
}, 30_000);

it('503 and mongo down once the database is gone, without leaking the URI', async () => {
  await stopMemoryMongo();
  stopped = true;
  const started = Date.now();
  const res = await GET();
  expect(res.status).toBe(503);
  const text = await res.text();
  expect(JSON.parse(text)).toEqual({ status: 'error', mongo: 'down' });
  expect(text).not.toContain(new URL(uri).host);
  expect(Date.now() - started).toBeLessThan(8000);
}, 60_000);
