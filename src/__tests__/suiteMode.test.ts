/**
 * Correm Suite mode (src/lib/suite/): off by default (every suite route 404, the Console routes as before); on: the
 * database step 001, staff SSO (state + cookie, code exchange, org provisioning, __Host-sid session), the org's
 * settings (own org only, admins only, X-App-Request), suite events, and the signed org summary / export / delete /
 * restore the platform's permanent delete uses. On a throwaway MongoDB; the suite is played by a mocked fetch and
 * by signing with the test secret.
 */
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import path from 'path';
import { NextRequest } from 'next/server';
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';

jest.setTimeout(180_000);

const SECRET = crypto.randomBytes(32).toString('hex');
const SUITE_ENV = { SUITE_URL: 'https://suite.example.test', SUITE_APP_ID: 'los', SUITE_APP_SECRET: SECRET, PUBLIC_URL: 'https://los.example.test' };
const ROOT = path.join(__dirname, '..', '..');

const suiteOn = () => Object.assign(process.env, SUITE_ENV);
const suiteOff = () => { for (const k of Object.keys(SUITE_ENV)) delete process.env[k]; };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let signing: typeof import('@/lib/suite/signing');
let scope: typeof import('@/lib/suite/scope');
let store: typeof import('@/lib/suite/store');
let mongoose: typeof import('mongoose');
let routes: Record<string, Any>;

const req = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {}) =>
  new NextRequest(`https://los.example.test${url}`, { method: init.method ?? 'GET', headers: init.headers, body: init.body as never });

const signed = (url: string, body: string | Uint8Array = '', o: { secret?: string; ts?: number } = {}) =>
  req(url, { method: 'POST', body, headers: { 'x-suite-signature': signing.signSuiteCall(o.secret ?? SECRET, 'POST', url, body, o.ts) } });

const orgCall = async (org: number | string, action: string, body: string | Uint8Array = '', query = '') => {
  const url = `/api/public/suite/orgs/${org}/${action}${query}`;
  return routes.orgAction.POST(signed(url, body), { params: Promise.resolve({ org: String(org), action }) });
};

const identity = (o: { user?: number; org?: number; orgName?: string; role?: string; orgRole?: string | null } = {}) => ({
  user: { id: o.user ?? 501, email: 'staff@example.test', name: 'Test Staff' },
  org: { id: o.org ?? 77, name: o.orgName ?? 'Acme Lending' },
  role: o.role ?? 'member', org_role: o.orgRole === undefined ? 'member' : o.orgRole, support: false,
});

/** Signs in through the mocked suite; returns the __Host-sid token. */
async function signIn(who = identity()): Promise<{ token: string; res: Response }> {
  const start = await routes.start.GET(req('/api/auth/sso/start?org=77'));
  expect(start.status).toBe(302);
  const loc = new URL(start.headers.get('location')!);
  expect(loc.origin + loc.pathname).toBe('https://suite.example.test/sso/authorize');
  expect(loc.searchParams.get('app')).toBe('los');
  expect(loc.searchParams.get('redirect_uri')).toBe('https://los.example.test/api/auth/sso/callback');
  const state = loc.searchParams.get('state')!;
  expect(start.cookies.get('sso_state')?.value).toBe(state);
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    expect(String(url)).toBe('https://suite.example.test/suite/sso/token');
    const h = (init?.headers ?? {}) as Record<string, string>;
    expect(h['x-suite-app']).toMatch(/^los:\d+:[0-9a-f]{64}$/);
    return new Response(JSON.stringify(who), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const res = await routes.callback.GET(req(`/api/auth/sso/callback?code=abc&state=${state}`, { headers: { cookie: `sso_state=${state}` } }));
  fetchMock.mockRestore();
  return { token: res.cookies.get('__Host-sid')?.value ?? '', res };
}

const staff = (token: string, extra: Record<string, string> = {}) => ({ cookie: `__Host-sid=${token}`, ...extra });

beforeAll(async () => {
  await startMemoryMongo();
  suiteOff();
  signing = await import('@/lib/suite/signing');
  scope = await import('@/lib/suite/scope');
  store = await import('@/lib/suite/store');
  mongoose = (await import('mongoose')).default as Any;
  routes = {
    start: await import('../app/api/auth/sso/start/route'),
    callback: await import('../app/api/auth/sso/callback/route'),
    logout: await import('../app/api/auth/logout/route'),
    status: await import('../app/api/auth/status/route'),
    org: await import('../app/api/suite/org/route'),
    events: await import('../app/api/public/suite/events/route'),
    orgAction: await import('../app/api/public/suite/orgs/[org]/[action]/route'),
    logo: await import('../app/api/suite/org/logo/route'),
    consolePut: await import('../app/api/internal/console/orgs/[id]/route'),
  };
});

afterAll(async () => {
  suiteOff();
  await stopMemoryMongo();
});

describe('suite signatures and org scoping (no database)', () => {
  it('accepts the suite signature over path+query and body; refuses another secret, another body and a stale one', () => {
    const body = Buffer.from('{"a":1}');
    const h = signing.signSuiteCall(SECRET, 'POST', '/api/public/suite/orgs/5/restore?part=0', body);
    expect(signing.verifySuiteCall(SECRET, h, 'POST', '/api/public/suite/orgs/5/restore?part=0', body)).toBe(true);
    expect(signing.verifySuiteCall(SECRET, h, 'POST', '/api/public/suite/orgs/5/restore?part=1', body)).toBe(false);
    expect(signing.verifySuiteCall(SECRET, h, 'POST', '/api/public/suite/orgs/5/restore?part=0', Buffer.from('{}'))).toBe(false);
    expect(signing.verifySuiteCall('x'.repeat(64), h, 'POST', '/api/public/suite/orgs/5/restore?part=0', body)).toBe(false);
    const old = signing.signSuiteCall(SECRET, 'POST', '/p', '', Date.now() - 6 * 60_000);
    expect(signing.verifySuiteCall(SECRET, old, 'POST', '/p', Buffer.alloc(0))).toBe(false);
    expect(signing.verifySuiteCall(SECRET, null, 'POST', '/p', Buffer.alloc(0))).toBe(false);
  });

  it('the app signature matches the platform format', () => {
    const ts = 1_700_000_000_000;
    const sig = signing.signAppCall(SECRET, 'los', 'post', '/suite/sso/token', '{"code":"x"}', ts);
    const want = crypto.createHmac('sha256', SECRET).update(['los', String(ts), 'POST', '/suite/sso/token', crypto.createHash('sha256').update('{"code":"x"}').digest('hex')].join('\n')).digest('hex');
    expect(sig).toBe(`los:${ts}:${want}`);
  });

  it('orgScoped always forces the session org; assertSameOrg refuses another org', () => {
    expect(scope.orgScoped({ orgUid: 'a' }, { orgUid: 'b', x: 1 })).toEqual({ orgUid: 'a', x: 1 });
    expect(() => scope.assertSameOrg({ orgUid: 'a' }, { orgUid: 'b' })).toThrow(scope.CrossOrgError);
    expect(() => scope.assertSameOrg({ orgUid: 'a' }, null)).toThrow(scope.CrossOrgError);
    expect(() => scope.assertSameOrg({ orgUid: 'a' }, { orgUid: 'a' })).not.toThrow();
  });
});

describe('suite mode off (today on Hostinger)', () => {
  it('every suite route answers 404', async () => {
    expect((await routes.start.GET(req('/api/auth/sso/start'))).status).toBe(404);
    expect((await routes.status.GET(req('/api/auth/status'))).status).toBe(404);
    expect((await routes.org.GET(req('/api/suite/org'))).status).toBe(404);
    expect((await routes.events.POST(signed('/api/public/suite/events', '{}'))).status).toBe(404);
    expect((await orgCall(77, 'summary')).status).toBe(404);
  });
});

describe('suite mode on', () => {
  beforeAll(() => { suiteOn(); });

  it('before the database step: sign-in answers 503 and nothing is created', async () => {
    expect((await routes.start.GET(req('/api/auth/sso/start'))).status).toBe(503);
    const d = await store.db();
    const names = (await d.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
    expect(names).not.toContain('suite_sessions');
  });

  it('the database step 001 (dry run changes nothing; --apply creates the collections and indexes; idempotent)', async () => {
    const env = { ...process.env, MONGODB_URI: process.env.MONGODB_URI };
    const script = path.join(ROOT, 'scripts/suite/001_suite_collections.mjs');
    expect(execFileSync(process.execPath, [script], { env, cwd: ROOT }).toString()).toMatch(/Dry run/);
    expect(await store.suiteReady()).toBe(false);
    execFileSync(process.execPath, [script, '--apply'], { env, cwd: ROOT });
    execFileSync(process.execPath, [script, '--apply'], { env, cwd: ROOT });
    store.resetSuiteReadyCache();
    expect(await store.suiteReady()).toBe(true);
  });

  it('the shared-secret ops routes (CRM retry/status/sync) are off in suite mode unless LOS_OPS_ROUTES=1', async () => {
    const retry = await import('../app/api/integrations/crm/retry/route');
    process.env.CRM_RETRY_CRON_SECRET = 'c'.repeat(40);
    const call = () => retry.POST(new Request('http://localhost/api/integrations/crm/retry', { method: 'POST', headers: { 'x-cron-secret': 'c'.repeat(40) } }));
    expect((await call()).status).toBe(404);
    process.env.LOS_OPS_ROUTES = '1';
    expect((await call()).status).toBe(200);
    delete process.env.LOS_OPS_ROUTES;
    delete process.env.CRM_RETRY_CRON_SECRET;
  });

  it('the Console routes are gone in suite mode', async () => {
    const id = crypto.randomUUID();
    const res = await routes.consolePut.PUT(new Request(`http://localhost/api/internal/console/orgs/${id}`, { method: 'PUT', body: '{}' }), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(404);
  });

  it('a callback without the browser state cookie (login CSRF) goes to the suite no-access page', async () => {
    const start = await routes.start.GET(req('/api/auth/sso/start'));
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
    const res = await routes.callback.GET(req(`/api/auth/sso/callback?code=abc&state=${state}`));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^https:\/\/suite\.example\.test\/no-access\?/);
  });

  it('first sign-in creates the org (link OFF), a __Host-sid session, and lands on /staff; the state is one use', async () => {
    const { token, res } = await signIn();
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://los.example.test/staff');
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const org = await (await store.db()).collection('orgs').findOne({ suiteOrgId: 77 });
    expect(org).toMatchObject({ slug: 'acme-lending', name: 'Acme Lending', status: 'disabled', apps: { los: true } });
    const st = await (await routes.status.GET(req('/api/auth/status', { headers: staff(token) }))).json();
    expect(st).toMatchObject({ signed_in: true, org_name: 'Acme Lending', role: 'member' });
    // A second sign-in of the same suite org reuses the org.
    await signIn();
    expect(await (await store.db()).collection('orgs').countDocuments({ suiteOrgId: 77 })).toBe(1);
  });

  it('org settings: own org only; members read, admins change (with X-App-Request); reserved and taken names refused', async () => {
    const member = (await signIn()).token;
    const admin = (await signIn(identity({ user: 502, orgRole: 'admin' }))).token;
    const g = await routes.org.GET(req('/api/suite/org', { headers: staff(member) }));
    expect(await g.json()).toMatchObject({ org: { slug: 'acme-lending', publicLink: false, link: 'https://los.example.test/acme-lending' } });
    const put = (token: string, body: unknown, h: Record<string, string> = { 'x-app-request': '1' }) =>
      routes.org.PUT(req('/api/suite/org', { method: 'PUT', headers: { ...staff(token, h), 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    expect((await put(member, { publicLink: true })).status).toBe(403);
    expect((await put(admin, { publicLink: true }, {})).status).toBe(403);
    expect((await put(admin, { slug: 'apply' })).status).toBe(422);
    await (await store.db()).collection('orgs').insertOne({ _id: crypto.randomUUID() as never, slug: 'taken-co', name: 'Other', status: 'active', apps: { los: true } });
    expect((await put(admin, { slug: 'taken-co' })).status).toBe(409);
    const ok = await put(admin, { publicLink: true, slug: 'acme' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ org: { slug: 'acme', publicLink: true } });
    expect((await routes.org.GET(req('/api/suite/org'))).status).toBe(401);
  });

  it('logo: admins upload PNG/JPEG/WEBP up to 200 KB (sniffed, never SVG), members only see it, own org only', async () => {
    const member = (await signIn()).token;
    const admin = (await signIn(identity({ user: 503, role: 'admin', orgRole: 'member' }))).token;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(64)]);
    const put = (token: string, body: Buffer, h: Record<string, string> = { 'x-app-request': '1' }) =>
      routes.logo.PUT(req('/api/suite/org/logo', { method: 'PUT', headers: staff(token, h), body: new Uint8Array(body) }));
    expect((await put(member, png)).status).toBe(403);
    expect((await put(admin, png, {})).status).toBe(403);
    expect((await put(admin, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).status).toBe(422);
    expect((await put(admin, Buffer.concat([png, Buffer.alloc(200 * 1024)]))).status).toBe(413);
    const ok = await put(admin, png);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ logo: { mime: 'image/png', size: png.length } });
    const view = await (await routes.org.GET(req('/api/suite/org', { headers: staff(member) }))).json();
    expect(view.org.logoPreview).toMatch(/^\/api\/suite\/org\/logo\?v=[0-9a-f]{16}$/);
    const img = await routes.logo.GET(req('/api/suite/org/logo', { headers: staff(member) }));
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await img.arrayBuffer()).equals(png)).toBe(true);
    expect((await routes.logo.GET(req('/api/suite/org/logo'))).status).toBe(401);
    expect((await routes.logo.DELETE(req('/api/suite/org/logo', { method: 'DELETE', headers: staff(member, { 'x-app-request': '1' }) }))).status).toBe(403);
    expect((await routes.logo.DELETE(req('/api/suite/org/logo', { method: 'DELETE', headers: staff(admin, { 'x-app-request': '1' }) }))).status).toBe(200);
    expect((await routes.logo.GET(req('/api/suite/org/logo', { headers: staff(member) }))).status).toBe(404);
    // An app-seat admin (role admin) is an admin even as a plain org member.
    expect((await (await routes.status.GET(req('/api/auth/status', { headers: staff(admin) }))).json()).role).toBe('admin');
  });

  it('suite events: bad signature 401; seat.revoked ends that session; tenant.suspended turns LOS off; resumed on again', async () => {
    const { token } = await signIn(identity({ user: 600 }));
    const ev = (e: unknown, secret?: string) => routes.events.POST(signed('/api/public/suite/events', JSON.stringify(e), { secret }));
    expect((await ev({ type: 'seat.revoked' }, 'y'.repeat(64))).status).toBe(401);
    expect((await ev({ type: 'seat.revoked', org_id: 77, data: { org_id: 77, user_id: 600 } })).status).toBe(204);
    expect((await (await routes.status.GET(req('/api/auth/status', { headers: staff(token) }))).json()).signed_in).toBe(false);
    expect((await ev({ type: 'tenant.suspended', org_id: 77, data: {} })).status).toBe(204);
    expect((await (await store.db()).collection('orgs').findOne({ suiteOrgId: 77 }))?.apps.los).toBe(false);
    expect((await ev({ type: 'tenant.resumed', org_id: 77, data: {} })).status).toBe(204);
    expect((await (await store.db()).collection('orgs').findOne({ suiteOrgId: 77 }))?.apps.los).toBe(true);
    // Operator-level org events (platform docs/lending-app-links.md).
    const orgs = await import('@/lib/orgs');
    const { token: t2 } = await signIn(identity({ user: 601 }));
    expect((await ev({ type: 'org.renamed', org_id: 77, data: { org_id: 77, name: 'Acme Renamed' } })).status).toBe(204);
    expect((await (await store.db()).collection('orgs').findOne({ suiteOrgId: 77 }))?.name).toBe('Acme Renamed');
    expect((await ev({ type: 'org.suspended', org_id: 77, data: { org_id: 77 } })).status).toBe(204);
    const susp = await orgs.findOrgByUid(String((await (await store.db()).collection('orgs').findOne({ suiteOrgId: 77 }))!._id));
    expect(susp?.suspended).toBe(true);
    expect(orgs.takesApplications({ ...susp!, status: 'active', apps: { los: true, crm: false, lms: false } })).toBe(false);
    expect((await (await routes.status.GET(req('/api/auth/status', { headers: staff(t2) }))).json()).signed_in).toBe(false);
    expect((await signIn()).res.headers.get('location')).toMatch(/no-access/);
    expect((await ev({ type: 'org.resumed', org_id: 77, data: { org_id: 77 } })).status).toBe(204);
    expect((await (await store.db()).collection('orgs').findOne({ suiteOrgId: 77 }))?.orgSuspended).toBeUndefined();
  });

  it('logout needs X-App-Request and ends the session', async () => {
    const { token } = await signIn();
    expect((await routes.logout.POST(req('/api/auth/logout', { method: 'POST', headers: staff(token) }))).status).toBe(403);
    const out = await routes.logout.POST(req('/api/auth/logout', { method: 'POST', headers: staff(token, { 'x-app-request': '1' }) }));
    expect(await out.json()).toEqual({ suite: 'https://suite.example.test' });
    expect((await (await routes.status.GET(req('/api/auth/status', { headers: staff(token) }))).json()).signed_in).toBe(false);
  });

  it('org data: summary, export (manifest), delete (link closed, sign-in 410), restore in parts, other orgs untouched', async () => {
    const d = await store.db();
    const org = await d.collection('orgs').findOne({ suiteOrgId: 77 });
    const orgUid = String(org!._id);
    const otherUid = crypto.randomUUID();
    const appIds = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    const bucket = new mongoose.mongo.GridFSBucket(d, { bucketName: 'applicationDocuments' });
    const fileId = new mongoose.Types.ObjectId();
    await new Promise<void>((resolve, reject) => {
      const up = bucket.openUploadStreamWithId(fileId, 'pan.pdf', { metadata: { applicationId: String(appIds[0]), kind: 'pan' } });
      up.once('finish', () => resolve()).once('error', reject);
      up.end(Buffer.from('%PDF-1.4 test'));
    });
    await d.collection('applications').insertMany([
      { _id: appIds[0], orgUid, firstName: 'A', createdAt: new Date('2026-12-01T00:00:00Z'), documents: [{ fileId, size: 13 }] },
      { _id: appIds[1], orgUid, firstName: 'B', createdAt: new Date('2026-12-02T00:00:00Z'), documents: [] },
      { orgUid: otherUid, firstName: 'C' },
    ] as never[]);

    expect((await orgCall(77, 'summary', '', '')).status).toBe(200);
    const s = await (await orgCall(77, 'summary')).json();
    expect(s).toMatchObject({ app: 'los', org: 77, linked: true, deleted: false, rows: 3, files: 1, bytes: 13, services: { los: { rows: 3, files: 1, bytes: 13 } } });
    expect(await (await orgCall(999, 'summary')).json()).toMatchObject({ linked: false, rows: 0 });

    const exp = await orgCall(77, 'export');
    expect(exp.headers.get('content-type')).toBe('application/x-tar');
    const tar = Buffer.from(await exp.arrayBuffer());
    const { tarEntries } = await import('@/lib/suite/tar');
    const names: string[] = [];
    let manifest: Any = null;
    for await (const e of tarEntries([tar])) {
      const parts: Buffer[] = [];
      for await (const b of e.body) parts.push(b);
      names.push(e.name);
      if (e.name === 'MANIFEST.json') manifest = JSON.parse(Buffer.concat(parts).toString('utf8'));
    }
    expect(names).toEqual(['db/orgs.json', 'db/applications.json', 'files/0.bin', 'files/index.json', 'MANIFEST.json']);
    expect(manifest).toMatchObject({ app: 'los', org: 77, complete: true });
    expect(manifest.entries).toHaveLength(4);

    const del = await (await orgCall(77, 'delete')).json();
    expect(del).toMatchObject({ ok: true, removed: { rows: 2, files: 1 } });
    expect(await d.collection('applications').countDocuments({ orgUid })).toBe(0);
    expect(await d.collection('applications').countDocuments({ orgUid: otherUid })).toBe(1);
    expect(await d.collection('applicationDocuments.files').countDocuments({ _id: fileId })).toBe(0);
    expect(await d.collection('orgs').findOne({ suiteOrgId: 77 })).toMatchObject({ status: 'disabled', apps: { los: false } });
    expect((await (await orgCall(77, 'delete')).json()).ok).toBe(true);
    expect((await (await orgCall(77, 'summary')).json()).deleted).toBe(true);
    const again = await signIn();
    expect(again.token).toBe('');
    expect(again.res.headers.get('location')).toMatch(/no-access/);

    const half = Math.ceil(tar.length / 2);
    expect((await orgCall(77, 'restore', tar.subarray(0, half), '?part=0')).status).toBe(200);
    expect((await orgCall(77, 'restore', tar.subarray(half), '?part=1')).status).toBe(200);
    const bad = await orgCall(77, 'restore', '', `?commit=${'0'.repeat(64)}`);
    expect(bad.status).toBe(409);
    const sha = crypto.createHash('sha256').update(tar).digest('hex');
    const done = await (await orgCall(77, 'restore', '', `?commit=${sha}`)).json();
    expect(done).toMatchObject({ ok: true, restored: { rows: 3, files: 1 } });
    const back = await d.collection('applications').find({ orgUid }).sort({ _id: 1 }).toArray();
    expect(back.map((a) => String(a._id))).toEqual(appIds.map(String));
    expect(back[0].createdAt).toBeInstanceOf(Date);
    expect(await d.collection('orgs').findOne({ suiteOrgId: 77 })).toMatchObject({ slug: 'acme', status: 'active', apps: { los: true } });
    expect((await d.collection('orgs').findOne({ suiteOrgId: 77 }))?.suiteDeletedAt).toBeUndefined();
    expect(await d.collection('applicationDocuments.files').countDocuments({ _id: fileId })).toBe(1);
    // A second restore is refused while the org has data.
    await orgCall(77, 'restore', tar, '?part=0');
    expect((await orgCall(77, 'restore', '', `?commit=${sha}`)).status).toBe(409);
  });

  it('org name follows the suite on sign-in; the Console storage quota is ignored in suite mode', async () => {
    await signIn(identity({ orgName: 'Acme Lending Pvt Ltd' }));
    const d = await store.db();
    expect((await d.collection('orgs').findOne({ suiteOrgId: 77 }))?.name).toBe('Acme Lending Pvt Ltd');
    await d.collection('orgs').updateOne({ suiteOrgId: 77 }, { $set: { storage: { blocked: true, filesUsedBytes: 10, filesLimitBytes: 10 } } });
    const orgs = await import('@/lib/orgs');
    const info = await orgs.findOrgBySlug('acme');
    expect(info?.storage).toEqual({ blocked: false });
    expect(orgs.storageRefusal(info!, 1_000_000)).toBeNull();
    suiteOff();
    const standalone = await orgs.findOrgBySlug('acme');
    expect(standalone?.storage.blocked).toBe(true);
    suiteOn();
    await signIn();
  });

  it('map_suite_orgs: explicit map only, dry run by default, --apply needs --i-have-backup, refuses conflicts', async () => {
    const fs = await import('fs');
    const os = await import('os');
    const d = await store.db();
    const uid = crypto.randomUUID();
    await d.collection('orgs').insertOne({ _id: uid as never, slug: 'beta-finance', name: 'Beta', status: 'active', apps: { los: true } });
    const script = path.join(ROOT, 'scripts/suite/map_suite_orgs.mjs');
    const mapFile = path.join(os.tmpdir(), `los-map-${uid}.json`);
    const run = (map: unknown, extra: string[] = []) => {
      fs.writeFileSync(mapFile, JSON.stringify(map));
      try {
        return { code: 0, out: execFileSync(process.execPath, [script, '--map', mapFile, ...extra], { env: process.env, cwd: ROOT, stdio: 'pipe' }).toString() };
      } catch (e) {
        const err = e as { status: number; stderr: Buffer; stdout: Buffer };
        return { code: err.status, out: `${err.stdout}${err.stderr}` };
      }
    };
    const good = [{ orgUid: uid, slug: 'beta-finance', suiteOrgId: 88 }, { slug: 'correm', suiteOrgId: 15 }];
    const dry = run(good);
    expect(dry.code).toBe(0);
    expect(dry.out).toMatch(/link beta-finance .* -> suite org 88/);
    expect(dry.out).toMatch(/home org record will be created/);
    expect(await d.collection('orgs').countDocuments({ suiteOrgId: { $in: [15, 88] } })).toBe(0);
    expect(run(good, ['--apply']).code).toBe(2);
    expect(run([{ slug: 'beta-finance', suiteOrgId: 77 }]).out).toMatch(/already linked/);
    expect(run([{ orgUid: uid, slug: 'acme', suiteOrgId: 89 }]).out).toMatch(/different orgs|another orgUid/);
    expect(run([{ slug: 'no-such-org', suiteOrgId: 90 }]).out).toMatch(/no LOS org/);
    expect(run(good, ['--apply', '--i-have-backup']).code).toBe(0);
    expect(await d.collection('orgs').findOne({ _id: uid as never })).toMatchObject({ suiteOrgId: 88 });
    expect(await d.collection('orgs').findOne({ slug: 'correm' })).toMatchObject({ suiteOrgId: 15, _id: '0578570a-d049-4f4a-99b4-d1b3dea67e20' });
    expect(run(good, ['--unmap', '--apply', '--i-have-backup']).code).toBe(0);
    expect(await d.collection('orgs').countDocuments({ suiteOrgId: { $in: [15, 88] } })).toBe(0);
    fs.rmSync(mapFile, { force: true });
  });

  it('LOS -> Lender CRM: a suite token for (org, lendercrm) only; refused or unlinked = not sent, retryable', async () => {
    const link = await import('@/lib/suite/crmLink');
    const { pushToCrm } = await import('@/lib/crmClient');
    const d = await store.db();
    const orgUid = String((await d.collection('orgs').findOne({ suiteOrgId: 77 }))!._id);
    link.clearCrmLinkCache();
    const calls: Array<{ url: string; body: unknown; sig: string }> = [];
    let answer: () => Response = () => new Response(JSON.stringify({ token: 'tok-77', expires_in: 300 }), { status: 200 });
    const spy = jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)), sig: (init?.headers as Record<string, string>)['x-suite-app'] });
      return answer();
    });
    try {
      const ok = await link.crmLinkFor(orgUid);
      expect(ok).toEqual({ ok: true, headers: { authorization: 'Suite tok-77', 'x-suite-org': '77' } });
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://suite.example.test/suite/tokens');
      expect(calls[0].body).toEqual({ audience: 'lendercrm', org_id: 77 });
      expect(calls[0].sig).toMatch(/^los:\d+:[0-9a-f]{64}$/);
      await link.crmLinkFor(orgUid);
      expect(calls).toHaveLength(1); // reused for 4 minutes
      link.clearCrmLinkCache();
      answer = () => new Response(JSON.stringify({ error: 'This organisation does not use lendercrm' }), { status: 403 });
      expect(await link.crmLinkFor(orgUid)).toMatchObject({ ok: false, retryable: true, error: expect.stringMatching(/both LOS and LOS Admin Login/) });
      const unlinked = crypto.randomUUID();
      await d.collection('orgs').insertOne({ _id: unlinked as never, slug: 'gamma-co', name: 'Gamma', status: 'active', apps: { los: true } });
      expect(await link.crmLinkFor(unlinked)).toMatchObject({ ok: false, retryable: true, error: expect.stringMatching(/not linked/) });
    } finally {
      spy.mockRestore();
      link.clearCrmLinkCache();
    }
    // The headers travel with the push (next to the intake key and HMAC).
    const seen: Record<string, string>[] = [];
    await pushToCrm({ externalId: 'x' }, { url: 'https://crm.example.test/intake', apiKey: 'k', hmacSecret: 's'.repeat(32), extraHeaders: { authorization: 'Suite tok-77', 'x-suite-org': '77' } },
      { fetchImpl: async (_u, init) => { seen.push(init.headers as Record<string, string>); return new Response(JSON.stringify({ lead: { id: 'L1' } }), { status: 201 }); } });
    expect(seen[0]).toMatchObject({ authorization: 'Suite tok-77', 'x-suite-org': '77', 'x-api-key': 'k' });
    expect(seen[0]['x-signature']).toMatch(/^[0-9a-f]{64}$/);
    // Standalone: no suite call at all.
    suiteOff();
    expect(await link.crmLinkFor(orgUid)).toEqual({ ok: true, headers: {} });
    suiteOn();
  });

  it('the in-app CRM retry: on by default in suite mode (10 min), off standalone, LOS_CRM_RETRY_INTERVAL_MIN overrides', async () => {
    const { retryIntervalMs, runCrmRetryOnce } = await import('@/lib/crmRetryScheduler');
    expect(retryIntervalMs({ ...SUITE_ENV })).toBe(600_000);
    expect(retryIntervalMs({})).toBeNull();
    expect(retryIntervalMs({ LOS_CRM_RETRY_INTERVAL_MIN: '5' })).toBe(300_000);
    expect(retryIntervalMs({ ...SUITE_ENV, LOS_CRM_RETRY_INTERVAL_MIN: 'off' })).toBeNull();
    const r = await runCrmRetryOnce();
    expect(r).not.toBeNull();
  });

  it('unsigned org calls are refused', async () => {
    const res = await routes.orgAction.POST(req('/api/public/suite/orgs/77/delete', { method: 'POST' }), { params: Promise.resolve({ org: '77', action: 'delete' }) });
    expect(res.status).toBe(401);
  });
});
