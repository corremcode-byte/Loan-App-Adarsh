/**
 * Multi-org P5: the Console keeps LOS's copy of each org (signed PUT), reads
 * its usage (signed GET), and an org's apply link takes applications only
 * while the org is active with LOS on. The email code is bound to the org it
 * was verified on, and the application is stored with that org. P6: the
 * application goes to the CRM with its org (orgUid, signed).
 * On a throwaway in-memory MongoDB, against a local fake CRM.
 */
import crypto from 'crypto';
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';
import { startFakeCrm, type FakeCrm } from './helpers/fakeCrm';
import { applicationRequest, requiredFiles } from './helpers/documents';

jest.setTimeout(180_000);

const mockAfterTasks: Array<() => Promise<unknown>> = [];
jest.mock('@/lib/afterResponse', () => ({
  runAfterResponse: jest.fn((_name: string, task: () => Promise<unknown>) => { mockAfterTasks.push(task); }),
}));
const mockSent: Array<{ to: string; code: string }> = [];
jest.mock('@/lib/mailer', () => ({
  ...jest.requireActual('@/lib/mailer'),
  usesConsoleMail: () => false,
  sendOtpEmail: jest.fn(async (to: string, code: string) => { mockSent.push({ to, code }); }),
}));

const SECRET = crypto.randomBytes(32).toString('hex');
const CORREM = '0578570a-d049-4f4a-99b4-d1b3dea67e20';
const ORG = crypto.randomUUID();
const SLUG = `zz-lender-${crypto.randomBytes(3).toString('hex')}`;

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let putOrg: Handler;
let getUsage: Handler;
let postApplication: (req: Request) => Promise<Response>;
let sendOtp: (req: Request) => Promise<Response>;
let verifyOtp: (req: Request) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Application: any;
let otp: typeof import('@/lib/otpCrypto');
let crmSync: typeof import('@/lib/crmSync');
let crm: FakeCrm;

const runAfterTasks = async () => { while (mockAfterTasks.length) await mockAfterTasks.shift()!(); };

const sign = (ts: string, method: string, path: string, body: string) => crypto.createHmac('sha256', SECRET)
  .update(`${ts}\n${method}\n${path}\n${crypto.createHash('sha256').update(body).digest('hex')}`).digest('hex');
const consoleCall = async (handler: Handler, method: 'PUT' | 'GET', id: string, payload?: unknown, { suffix = '', good = true } = {}) => {
  const path = `/api/internal/console/orgs/${id}${suffix}`;
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const ts = String(Date.now());
  const req = new Request(`http://localhost${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-console-timestamp': ts, 'x-console-signature': good ? sign(ts, method, path, body) : '0'.repeat(64) },
    ...(method === 'PUT' ? { body } : {}),
  });
  const res = await handler(req, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const orgPayload = (patch: Record<string, unknown> = {}) => ({
  id: ORG, slug: SLUG, name: 'ZZ Lender', status: 'active',
  apps: { los: true, crm: true, lms: false }, limits: { filesBytes: 5 * 1024 ** 3, dbBytes: 1024 ** 3 }, adminEmail: 'admin@zz.example', ...patch,
});

const json = (path: string, body: unknown) => new Request(`http://localhost${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.8.${crypto.randomInt(0, 250)}.${crypto.randomInt(0, 250)}` }, body: JSON.stringify(body),
});
const form = (overrides: Record<string, unknown> = {}) => ({
  phoneNumber: `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`,
  loanType: 'unsecured',
  firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: `asha.${crypto.randomInt(0, 1e9)}@example.com`,
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
  occupation: 'salaried', employerName: 'Infosys Ltd', monthlyIncome: 90000, yearsOfExperience: 8,
  hasExistingLoans: 'no', existingLoans: [],
  loanAmount: 300000, loanPurpose: 'home-renovation', preferredTenure: 36, interestRate: 12,
  expectedEMI: 0, cibilScore: 760,
  ...overrides,
});
const submit = async (body: Record<string, unknown>) => {
  const res = await postApplication(applicationRequest(body, requiredFiles()));
  return { status: res.status, body: await res.json() };
};
/** The OTP routes on an org's link: returns the token. */
const verifiedToken = async (email: string, orgSlug?: string) => {
  const extra = orgSlug ? { orgSlug } : {};
  expect((await sendOtp(json('/api/otp/email/send', { email, ...extra }))).status).toBe(200);
  const code = mockSent.filter((m) => m.to === email).at(-1)!.code;
  const v = await verifyOtp(json('/api/otp/email/verify', { email, otp: code, ...extra }));
  expect(v.status).toBe(200);
  return (await v.json()).token as string;
};

beforeAll(async () => {
  process.env.OTP_SIGNING_KEY = 'test-otp-signing-key-0123456789abcdef';
  process.env.CONSOLE_SECRET = SECRET;
  delete process.env.DEFAULT_ORG_SLUG;
  await startMemoryMongo();
  crm = await startFakeCrm();
  Object.assign(process.env, { CRM_INTAKE_URL: crm.url, CRM_INTAKE_API_KEY: crm.apiKey, ALLOW_REMOTE_DB: 'false' });
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  ({ PUT: putOrg } = await import('../app/api/internal/console/orgs/[id]/route'));
  ({ GET: getUsage } = await import('../app/api/internal/console/orgs/[id]/usage/route'));
  ({ POST: postApplication } = await import('../app/api/applications/route'));
  ({ POST: sendOtp } = await import('../app/api/otp/email/send/route'));
  ({ POST: verifyOtp } = await import('../app/api/otp/email/verify/route'));
  Application = (await import('../models/Application')).default;
  otp = await import('../lib/otpCrypto');
  crmSync = await import('../lib/crmSync');
  await (await import('../lib/mongodb')).default();
});

beforeEach(() => {
  crm.mode = 'up';
  crm.documentsMode = 'up';
  crm.requests.length = 0;
  mockAfterTasks.length = 0;
});

afterAll(async () => {
  await crm?.close();
  await stopMemoryMongo();
});

describe('the Console link', () => {
  it('refuses an unsigned or wrongly signed call (401)', async () => {
    expect((await consoleCall(putOrg, 'PUT', ORG, orgPayload(), { good: false })).status).toBe(401);
    expect((await consoleCall(getUsage, 'GET', ORG, undefined, { suffix: '/usage', good: false })).status).toBe(401);
  });

  it('stores the org; the same PUT again updates it', async () => {
    const r = await consoleCall(putOrg, 'PUT', ORG, orgPayload());
    expect(r).toMatchObject({ status: 200, body: { success: true, outcome: 'created', los: 'on' } });
    const again = await consoleCall(putOrg, 'PUT', ORG, orgPayload({ name: 'ZZ Lender Ltd' }));
    expect(again.body).toMatchObject({ outcome: 'updated', los: 'on' });
  });

  it('refuses a slug of another org (409) and a bad body (422)', async () => {
    const other = crypto.randomUUID();
    const taken = await consoleCall(putOrg, 'PUT', other, orgPayload({ id: other }));
    expect(taken).toMatchObject({ status: 409, body: { code: 'SLUG_TAKEN' } });
    expect((await consoleCall(putOrg, 'PUT', other, { id: other, slug: 'x' })).status).toBe(422);
    expect((await consoleCall(putOrg, 'PUT', other, orgPayload({ id: ORG, slug: 'zz-other' }))).status).toBe(422);
    expect((await consoleCall(putOrg, 'PUT', 'not-a-uuid', orgPayload())).status).toBe(404);
  });
});

describe('an org\'s apply link', () => {
  it('the email is verified on the org\'s link the application is stored with the org and sent to the CRM in that org (P6)', async () => {
    const f = form();
    const token = await verifiedToken(f.email as string, SLUG);
    expect(otp.verifyEmailToken(token)).toMatchObject({ ok: true, orgUid: ORG });
    const r = await submit({ ...f, orgSlug: SLUG, emailVerificationToken: token });
    expect(r.status).toBe(200);
    const stored = await Application.findOne({ email: f.email }).lean();
    expect(stored.orgUid).toBe(ORG);
    expect(stored).not.toHaveProperty('orgSlug');
    await runAfterTasks();
    const lead = crm.leads.get(String(stored._id));
    expect(lead?.body.orgUid).toBe(ORG); // P6: the CRM is told the org, inside the signed body
    expect((await Application.findById(stored._id).lean()).crmSyncStatus).toBe('sent');
    expect((await crmSync.retryDueApplications()).checked).toBe(0);
  });

  it('/apply without a slug is Correm\'s, as before, and goes to the CRM', async () => {
    const f = form();
    const r = await submit({ ...f, emailVerificationToken: await verifiedToken(f.email as string) });
    expect(r.status).toBe(200);
    expect((await Application.findOne({ email: f.email }).lean()).orgUid).toBe(CORREM);
    await runAfterTasks();
    expect(crm.leads.size).toBeGreaterThan(0);
  });

  it('a token verified on another org\'s link is refused (401 other-org)', async () => {
    const f = form();
    const corremToken = await verifiedToken(f.email as string);
    const r = await submit({ ...f, orgSlug: SLUG, emailVerificationToken: corremToken });
    expect(r).toMatchObject({ status: 401, body: { code: 'EMAIL_NOT_VERIFIED', reason: 'other-org' } });
    const orgToken = otp.signEmailToken(f.email as string, Date.now(), ORG);
    expect((await submit({ ...f, emailVerificationToken: orgToken })).body).toMatchObject({ reason: 'other-org' });
    expect(await Application.countDocuments({ email: f.email })).toBe(0);
  });

  it('an unknown slug: 404 for the code and the application', async () => {
    const f = form();
    expect((await sendOtp(json('/api/otp/email/send', { email: f.email, orgSlug: 'zz-nobody' }))).status).toBe(404);
    const r = await submit({ ...f, orgSlug: 'zz-nobody' });
    expect(r).toMatchObject({ status: 404, body: { code: 'ORG_NOT_FOUND' } });
  });

  it.each([
    ['disabled', { status: 'disabled' }],
    ['LOS turned off', { apps: { los: false, crm: true, lms: false } }],
  ])('%s: no code is sent and no application is taken (403); turned back on, it works again', async (_label, patch) => {
    await consoleCall(putOrg, 'PUT', ORG, orgPayload(patch));
    const f = form();
    const before = mockSent.length;
    const send = await sendOtp(json('/api/otp/email/send', { email: f.email, orgSlug: SLUG }));
    expect(send.status).toBe(403);
    expect(mockSent.length).toBe(before);
    const token = otp.signEmailToken(f.email as string, Date.now(), ORG);
    const r = await submit({ ...f, orgSlug: SLUG, emailVerificationToken: token });
    expect(r).toMatchObject({ status: 403, body: { code: 'ORG_UNAVAILABLE' } });
    expect(await Application.countDocuments({ email: f.email })).toBe(0);

    await consoleCall(putOrg, 'PUT', ORG, orgPayload());
    expect((await submit({ ...f, orgSlug: SLUG, emailVerificationToken: token })).status).toBe(200);
  });
});

describe('an org\'s public LOS page (/<slug>, /<slug>/apply, /<slug>/emi-calculator)', () => {
  afterAll(async () => { await consoleCall(putOrg, 'PUT', ORG, orgPayload()); });

  it('active with LOS on: open, with the org (its name goes in the header)', async () => {
    await consoleCall(putOrg, 'PUT', ORG, orgPayload());
    const { publicOrgPage } = await import('@/lib/orgs');
    const page = await publicOrgPage(SLUG);
    expect(page.state).toBe('open');
    expect(page.state === 'open' && page.org.name).toBe('ZZ Lender');
  });

  it.each([
    ['disabled', { status: 'disabled' }],
    ['LOS turned off', { apps: { los: false, crm: true, lms: false } }],
  ])('%s: "inactive" (generic page, no name, no form)', async (_label, patch) => {
    await consoleCall(putOrg, 'PUT', ORG, orgPayload(patch));
    const { publicOrgPage } = await import('@/lib/orgs');
    expect(await publicOrgPage(SLUG)).toEqual({ state: 'inactive' });
  });

  it('unknown slug: not found; no slug: the home org (built-in Correm)', async () => {
    const { publicOrgPage } = await import('@/lib/orgs');
    expect(await publicOrgPage('zz-nobody-here')).toEqual({ state: 'not-found' });
    const home = await publicOrgPage();
    expect(home.state === 'open' && home.org.slug).toBe('correm');
  });
});

describe('usage', () => {
  it('counts only the org\'s applications and stored document bytes', async () => {
    const r = await consoleCall(getUsage, 'GET', ORG, undefined, { suffix: '/usage' });
    expect(r.status).toBe(200);
    const apps = await Application.find({ orgUid: ORG }).lean();
    // Only files LOS still stores (P6: a document the CRM confirmed is deleted from LOS).
    const bytes = apps.flatMap((a: { documents: Array<{ size: number; fileDeletedAt?: Date | null }> }) => a.documents)
      .filter((d: { fileDeletedAt?: Date | null }) => !d.fileDeletedAt).reduce((n: number, d: { size: number }) => n + d.size, 0);
    expect(r.body.usage).toMatchObject({ applications: apps.length, files_bytes: bytes });
    expect(r.body.usage.db_bytes).toBeGreaterThan(0); // P8: the size of the org's records
    expect(apps.length).toBe(3);
    expect(bytes).toBeGreaterThan(0);
    expect((await consoleCall(getUsage, 'GET', crypto.randomUUID(), undefined, { suffix: '/usage' })).status).toBe(404);
  });
});

describe('P8: storage limit', () => {
  afterAll(async () => { await consoleCall(putOrg, 'PUT', ORG, orgPayload()); });

  it('blocked by the Console: the application (it carries documents) is refused with 413, nothing stored; unblocked: taken again', async () => {
    expect((await consoleCall(putOrg, 'PUT', ORG, orgPayload({ storage: { blocked: true, state: 'blocked', filesUsedBytes: 100, filesLimitBytes: 100 } }))).status).toBe(200);
    const f = form();
    const token = await verifiedToken(f.email as string, SLUG);
    const r = await submit({ ...f, orgSlug: SLUG, emailVerificationToken: token });
    expect(r.status).toBe(413);
    expect(r.body).toMatchObject({ code: 'storage_quota_exceeded' });
    expect(r.body.error).toContain('cannot accept documents');
    expect(await Application.countDocuments({ email: f.email })).toBe(0);

    expect((await consoleCall(putOrg, 'PUT', ORG, orgPayload({ storage: { blocked: false, state: 'warning', filesUsedBytes: 90, filesLimitBytes: 10 * 1024 ** 2 } }))).status).toBe(200);
    expect((await submit({ ...f, orgSlug: SLUG, emailVerificationToken: token })).status).toBe(200);
  });

  it('not blocked yet, but these files would go over the limit: 413', async () => {
    expect((await consoleCall(putOrg, 'PUT', ORG, orgPayload({ storage: { blocked: false, state: 'warning', filesUsedBytes: 999_990, filesLimitBytes: 1_000_000 } }))).status).toBe(200);
    const f = form();
    const r = await submit({ ...f, orgSlug: SLUG, emailVerificationToken: await verifiedToken(f.email as string, SLUG) });
    expect([r.status, r.body.code]).toEqual([413, 'storage_quota_exceeded']);
  });

  it('another org is not affected by this org block (Correm, /apply)', async () => {
    expect((await consoleCall(putOrg, 'PUT', ORG, orgPayload({ storage: { blocked: true, filesUsedBytes: 1, filesLimitBytes: 1 } }))).status).toBe(200);
    const f = form();
    expect((await submit({ ...f, emailVerificationToken: await verifiedToken(f.email as string) })).status).toBe(200);
  });
});
