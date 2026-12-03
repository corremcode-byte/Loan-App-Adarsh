/**
 * Pushing every new LOS application to the Lender CRM, end to end inside LOS:
 * the real routes (POST /api/applications, the cron retry, the admin retry),
 * the real model, a throwaway in-memory MongoDB (never .env.local's database)
 * and a local fake CRM intake that follows docs/EXTERNAL_INTAKE.md.
 *
 * after() is captured, so each test decides when the push runs: exactly what
 * happens after the applicant already has their answer.
 */
import crypto from 'crypto';
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';
import { startFakeCrm, type FakeCrm } from './helpers/fakeCrm';
import { applicationRequest } from './helpers/documents';

jest.setTimeout(120_000);

const mockAfterTasks: Array<() => Promise<unknown>> = [];
jest.mock('@/lib/afterResponse', () => ({
  runAfterResponse: jest.fn((_name: string, task: () => Promise<unknown>) => { mockAfterTasks.push(task); }),
}));
type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
let postApplication: Handler;
let postRetry: Handler;
let getStatus: Handler;
let postAdminRetry: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Application: any;
let crm: FakeCrm;
const CRON_SECRET = crypto.randomBytes(24).toString('hex');

const runAfterTasks = async () => { while (mockAfterTasks.length) await mockAfterTasks.shift()!(); };
const cron = (secret = CRON_SECRET) => postRetry(new Request('http://localhost/api/integrations/crm/retry', { method: 'POST', headers: { 'x-cron-secret': secret } }));
/** The one-application retry (was the admin button): now protected by x-cron-secret. */
const adminRetry = (id: string, secret: string | null = CRON_SECRET) => postAdminRetry(
  new Request(`http://localhost/api/applications/${id}/crm-sync`, { method: 'POST', headers: secret ? { 'x-cron-secret': secret } : {} }),
  { params: Promise.resolve({ id }) }
);
const status = (secret: string | null = CRON_SECRET) => getStatus(new Request('http://localhost/api/integrations/crm/status', { headers: secret ? { 'x-cron-secret': secret } : {} }));
const load = (id: string) => Application.findById(id).lean();
/** The application pushes only (each lead push is followed by its document uploads). */
const leadRequests = () => crm.requests.filter((r) => r.path === '/leads/external-intake');
/** Time passing: make every scheduled retry due now. */
const makeDue = () => Application.updateMany({}, { $set: { crmNextAttemptAt: new Date(Date.now() - 1000) } });

const form = (overrides: Record<string, unknown> = {}) => ({
  phoneNumber: `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`,
  loanType: 'secured',
  firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: 'asha.rao@example.com',
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
  occupation: 'business', employerName: 'Rao Traders', monthlyIncome: 90000, yearsOfExperience: 8,
  gstinNumber: '27AAPFU0939F1ZV',
  hasExistingLoans: 'yes',
  existingLoans: [{ loanType: 'car', outstandingAmount: 120000, emi: 6500, tenure: 'quarterly' }],
  collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
  loanAmount: 500000, loanPurpose: 'business-expansion', preferredTenure: 36, interestRate: 12,
  expectedEMI: 0, cibilScore: 760,
  ...overrides,
});
const submit = async (overrides: Record<string, unknown> = {}) => {
  const res = await postApplication(applicationRequest(form(overrides)));
  const body = await res.json();
  return { res, body, id: body.application?._id ? String(body.application._id) : undefined };
};

beforeAll(async () => {
  await startMemoryMongo();
  crm = await startFakeCrm();
  Object.assign(process.env, {
    CRM_INTAKE_URL: crm.url, CRM_INTAKE_API_KEY: crm.apiKey, CRM_RETRY_CRON_SECRET: CRON_SECRET, ALLOW_REMOTE_DB: 'false',
  });
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  ({ POST: postApplication } = await import('../app/api/applications/route'));
  ({ POST: postRetry } = await import('../app/api/integrations/crm/retry/route'));
  ({ GET: getStatus } = await import('../app/api/integrations/crm/status/route'));
  ({ POST: postAdminRetry } = await import('../app/api/applications/[id]/crm-sync/route'));
  Application = (await import('../models/Application')).default;
  await (await import('../lib/mongodb')).default(); // connect now: the cleanup below runs before any route does
});

beforeEach(async () => {
  crm.mode = 'up';
  crm.hmacSecret = null;
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  crm.documentsMode = 'up';
  crm.leads.clear();
  crm.documents.clear();
  crm.requests.length = 0;
  mockAfterTasks.length = 0;
  await Application.deleteMany({});
});

afterAll(async () => {
  await crm?.close();
  await stopMemoryMongo();
});

describe('Part A: the schema keeps what the form sends', () => {
  it('keeps cibilScore, hasExistingLoans, existingLoans[].tenure and the GSTIN', async () => {
    const { id } = await submit();
    const stored = await load(id!);
    expect(stored.cibilScore).toBe(760);
    expect(stored.hasExistingLoans).toBe('yes');
    expect(stored.existingLoans[0].tenure).toBe('quarterly');
    expect(stored.gstinNumber).toBe('27AAPFU0939F1ZV');
  });

  it('has the CRM sync fields, starting as pending', async () => {
    const { id } = await submit();
    expect(await load(id!)).toMatchObject({ crmSyncStatus: 'pending', crmSyncAttempts: 0, crmLeadId: null, crmLastError: '', crmSyncedAt: null });
  });

  it('a submitted crmSyncStatus/status/crmLeadId is ignored (the server owns them)', async () => {
    const { id } = await submit({ crmSyncStatus: 'sent', crmLeadId: 'forged', status: 'approved', adminNotes: 'self-approved', crmRetryable: false });
    expect(await load(id!)).toMatchObject({ crmSyncStatus: 'pending', crmLeadId: null, status: 'pending', adminNotes: '', crmRetryable: true });
  });
});

describe('Part B: push to the CRM after the response', () => {
  it('the applicant gets their answer first; the push then sends the CRM contract and records the lead', async () => {
    const { res, body, id } = await submit();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(crm.requests).toHaveLength(0); // nothing sent before the response
    expect(mockAfterTasks).toHaveLength(1);

    await runAfterTasks();
    const stored = await load(id!);
    expect(stored.crmSyncStatus).toBe('sent');
    expect(stored.crmLeadId).toBe(crm.leads.get(id!)!.id);
    expect(stored.crmSyncedAt).toBeInstanceOf(Date);

    const sent = crm.leads.get(id!)!.body;
    expect(sent).toMatchObject({
      externalId: id, contactName: 'Asha Rao', pan: 'ABCDE1234F', aadhaar: '234567890123', expectedLoanAmount: 500000,
      dateOfBirth: '1990-04-15', preferredTenure: 36, cibilScore: 760, businessIdentifier: '27AAPFU0939F1ZV',
      existingLoans: [{ loanType: 'car', outstandingAmount: 120000, emi: 6500, tenure: 'quarterly' }],
    });
  });

  it('CRM down: the applicant still gets success, the app is marked failed; a later retry sends it', async () => {
    crm.mode = 'down';
    const { res, body, id } = await submit({ firstName: 'Ravi', email: 'ravi@example.com' });
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);

    await runAfterTasks();
    let stored = await load(id!);
    expect(stored).toMatchObject({ crmSyncStatus: 'failed', crmSyncAttempts: 1, crmRetryable: true, crmLeadId: null });
    expect(stored.crmLastError).toBe('CRM error (HTTP 503)');
    for (const personal of ['Ravi', 'ravi@example.com', stored.phoneNumber, 'ABCDE1234F', '234567890123']) expect(stored.crmLastError).not.toContain(personal);
    expect(stored.crmNextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // Not due yet: the cron leaves it alone.
    crm.mode = 'up';
    expect(await (await cron()).json()).toMatchObject({ checked: 0 });

    await makeDue();
    const summary = await (await cron()).json();
    expect(summary).toMatchObject({ checked: 1, sent: 1, failed: 0 });
    stored = await load(id!);
    expect(stored).toMatchObject({ crmSyncStatus: 'sent', crmLastError: '', crmNextAttemptAt: null });
    expect(stored.crmLeadId).toBe(crm.leads.get(id!)!.id);
  });

  it('CRM unreachable (nothing listening) counts as a retryable failure too', async () => {
    // A port that was just freed: nothing listens there, so the connection is refused.
    const http = await import('http');
    const probe = http.createServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
    const { port } = probe.address() as { port: number };
    await new Promise<void>((r) => probe.close(() => r()));
    process.env.CRM_INTAKE_URL = `http://127.0.0.1:${port}/leads/external-intake`;
    try {
      const { id } = await submit();
      await runAfterTasks();
      expect(await load(id!)).toMatchObject({ crmSyncStatus: 'failed', crmRetryable: true, crmLastError: 'CRM unreachable (ECONNREFUSED)' });
    } finally {
      process.env.CRM_INTAKE_URL = crm.url;
    }
  });

  it('pushed twice: the CRM answers alreadyExisted, it counts as sent, and there is still one lead', async () => {
    const { id } = await submit();
    // The CRM got it, but LOS never recorded that (say the process stopped first).
    const first = await fetch(crm.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': crm.apiKey }, body: JSON.stringify({ externalId: id, orgUid: '0578570a-d049-4f4a-99b4-d1b3dea67e20', contactName: 'Asha Rao', phone: '9123456780' }) });
    expect(first.status).toBe(201);

    await runAfterTasks();
    const stored = await load(id!);
    expect(stored.crmSyncStatus).toBe('sent');
    expect(stored.crmLeadId).toBe(crm.leads.get(id!)!.id);
    expect(crm.leads.size).toBe(1);

    // And a sent application is not pushed again by the admin button.
    const again = await (await adminRetry(id!)).json();
    expect(again.result).toEqual({ outcome: 'skipped', reason: 'already-sent' });
    expect(leadRequests().filter((r) => JSON.parse(r.raw).externalId === id)).toHaveLength(2);
  });

  it('signing on: requests carry a valid x-timestamp/x-signature the CRM accepts', async () => {
    const secret = crypto.randomBytes(32).toString('hex');
    crm.hmacSecret = secret;
    process.env.CRM_INTAKE_HMAC_SECRET = secret;
    const { id } = await submit();
    await runAfterTasks();
    expect((await load(id!)).crmSyncStatus).toBe('sent');
    const req = leadRequests().at(-1)!;
    expect(req.headers['x-signature']).toBe(crypto.createHmac('sha256', secret).update(`${req.headers['x-timestamp']}.${req.raw}`).digest('hex'));
  });

  it('signing off: no signature headers; a CRM that requires signing refuses (retryable, not a data problem)', async () => {
    const { id } = await submit();
    await runAfterTasks();
    expect(leadRequests().at(-1)!.headers['x-signature']).toBeUndefined();
    expect((await load(id!)).crmSyncStatus).toBe('sent');

    crm.hmacSecret = crypto.randomBytes(32).toString('hex');
    const second = await submit();
    await runAfterTasks();
    expect(await load(second.id!)).toMatchObject({ crmSyncStatus: 'failed', crmRetryable: true, crmLastError: 'CRM refused the API key or signature (HTTP 401) (missing-header)' });
  });

  it('a CRM validation error (400) is failed for good, shows the field errors, and the cron stops retrying it', async () => {
    crm.mode = 'validation';
    const { id } = await submit();
    await runAfterTasks();
    const stored = await load(id!);
    expect(stored).toMatchObject({ crmSyncStatus: 'failed', crmRetryable: false, crmSyncAttempts: 1, crmNextAttemptAt: null });
    expect(stored.crmValidationErrors).toEqual({
      'address.pincode': ['The pincode field must be a valid 6-digit pincode.'],
      gender: ['The gender field must be one of: male, female, other.'],
    });

    crm.mode = 'up';
    await makeDue();
    expect(await (await cron()).json()).toMatchObject({ checked: 0, sent: 0 });

    // The admin "Retry CRM sync" button still can.
    const manual = await (await adminRetry(id!)).json();
    expect(manual.result.outcome).toBe('sent');
    expect(manual.crm).toMatchObject({ crmSyncStatus: 'sent', crmValidationErrors: null });
  });

  it('the cron stops after 10 failed attempts', async () => {
    crm.mode = 'down';
    const { id } = await submit();
    await runAfterTasks();
    for (let i = 2; i <= 10; i++) { await makeDue(); await cron(); }
    const stored = await load(id!);
    expect(stored.crmSyncAttempts).toBe(10);
    expect(stored.crmNextAttemptAt).toBeNull(); // no 11th try is scheduled
    await makeDue();
    await cron();
    expect((await load(id!)).crmSyncAttempts).toBe(10);
    crm.mode = 'up';
    await makeDue();
    expect(await (await cron()).json()).toMatchObject({ checked: 0 });
  });

  it('backoff doubles, and 429 waits at least Retry-After', async () => {
    const { crmBackoffMs } = await import('../lib/crmSync');
    expect([1, 2, 3, 4].map(crmBackoffMs)).toEqual([60_000, 120_000, 240_000, 480_000]);
    expect(crmBackoffMs(20)).toBe(6 * 60 * 60 * 1000);
    crm.mode = 'rate-limited';
    const { id } = await submit();
    const before = Date.now();
    await runAfterTasks();
    expect((await load(id!)).crmNextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 120_000);
  });

  it('the retry route needs the cron secret', async () => {
    expect((await cron('wrong-secret')).status).toBe(401);
    expect((await postRetry(new Request('http://localhost/x', { method: 'POST' }))).status).toBe(401);
    const saved = process.env.CRM_RETRY_CRON_SECRET;
    delete process.env.CRM_RETRY_CRON_SECRET;
    try {
      expect((await cron()).status).toBe(503);
    } finally {
      process.env.CRM_RETRY_CRON_SECRET = saved;
    }
  });

  it('without CRM config nothing is pushed and the application stays pending', async () => {
    const saved = process.env.CRM_INTAKE_URL;
    delete process.env.CRM_INTAKE_URL;
    try {
      const { res, id } = await submit();
      expect(res.status).toBe(200);
      expect(mockAfterTasks).toHaveLength(0);
      expect((await load(id!)).crmSyncStatus).toBe('pending');
    } finally {
      process.env.CRM_INTAKE_URL = saved;
    }
  });

  it('on a remote DB in development the push is blocked unless ALLOW_REMOTE_DB=true', async () => {
    const { id } = await submit();
    const { syncApplication } = await import('../lib/crmSync');
    const uri = process.env.MONGODB_URI;
    process.env.MONGODB_URI = 'mongodb+srv://u:p@cluster0.example.mongodb.net/db';
    try {
      expect(await syncApplication(id!)).toEqual({ outcome: 'skipped', reason: 'db-guard' });
    } finally {
      process.env.MONGODB_URI = uri;
    }
    expect((await load(id!)).crmSyncStatus).toBe('pending');
  });

  it('sends the LOS eligibility as the CRM fields, not in notes', async () => {
    const { id } = await submit();
    await runAfterTasks();
    const sent = crm.leads.get(id!)!.body;
    expect(sent).not.toHaveProperty('notes');
    expect(typeof sent.losEligibilityScore).toBe('number');
    expect(['likely_approved', 'likely_rejected', 'pending']).toContain(sent.losEligibilityStatus);
    expect(sent.losExpectedEmi).toBeGreaterThan(0);
    const stored = await load(id!);
    expect(sent.losEligibilityScore).toBe(stored.eligibilityScore);
    expect(sent.losEligibilityStatus).toBe(stored.eligibilityStatus);
  });
});

describe('Part 2: no admin panel; ops use secret-protected routes', () => {
  it('the one-application retry needs x-cron-secret (no admin session any more)', async () => {
    crm.mode = 'validation';
    const { id } = await submit();
    await runAfterTasks();
    crm.mode = 'up';
    expect((await adminRetry(id!, null)).status).toBe(401);
    expect((await adminRetry(id!, 'not-the-secret')).status).toBe(401);
    const ok = await adminRetry(id!);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.result.outcome).toBe('sent');
    expect(body.crm).toMatchObject({ crmSyncStatus: 'sent' });
    expect(JSON.stringify(body)).not.toMatch(/Asha|asha\.rao|ABCDE1234F|234567890123/);
    expect((await adminRetry('6650f1a2b3c4d5e6f7a8b9c0')).status).toBe(404);
  });

  it('GET /api/integrations/crm/status needs x-cron-secret', async () => {
    expect((await status(null)).status).toBe(401);
    expect((await status('wrong')).status).toBe(401);
    const saved = process.env.CRM_RETRY_CRON_SECRET;
    delete process.env.CRM_RETRY_CRON_SECRET;
    try {
      expect((await status()).status).toBe(503);
    } finally {
      process.env.CRM_RETRY_CRON_SECRET = saved;
    }
  });

  it('status counts applications by sync status and lists failed ones by id only, with no personal data', async () => {
    const sentApp = await submit();
    await runAfterTasks();
    crm.mode = 'validation';
    const failedApp = await submit({ firstName: 'Ravi', lastName: 'Kumar', email: 'ravi.kumar@example.com', panNumber: 'PQRSX6789K' });
    await runAfterTasks();
    crm.mode = 'down';
    const retryingApp = await submit();
    await runAfterTasks();
    const saved = process.env.CRM_INTAKE_URL;
    delete process.env.CRM_INTAKE_URL;
    const pendingApp = await submit();
    process.env.CRM_INTAKE_URL = saved;

    const res = await status();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.counts).toEqual({ pending: 1, sent: 1, failed: 2 });
    const byId = Object.fromEntries(body.failed.map((f: { id: string }) => [f.id, f]));
    expect(byId[failedApp.id!]).toMatchObject({ attempts: 1, autoRetry: false, rejectedFields: ['address.pincode', 'gender'] });
    expect(byId[retryingApp.id!]).toMatchObject({ attempts: 1, autoRetry: true, error: 'CRM error (HTTP 503)', rejectedFields: [] });
    expect(Object.keys(byId[failedApp.id!]).sort()).toEqual(['attempts', 'autoRetry', 'error', 'id', 'lastTriedAt', 'nextAttemptAt', 'rejectedFields']);
    expect(body.failed.map((f: { id: string }) => f.id)).not.toContain(sentApp.id);
    expect(body.failed.map((f: { id: string }) => f.id)).not.toContain(pendingApp.id);

    const text = JSON.stringify(body);
    // Names, contacts and KYC: none may appear (digit-only values could collide with ids or times, so they're covered by the key list above).
    for (const personal of ['Ravi', 'Kumar', 'ravi.kumar', 'PQRSX6789K', 'ABCDE1234F', 'Asha', 'Rao Traders', '27AAPFU0939F1ZV', 'MG Road', 'Pune']) {
      expect(text).not.toContain(personal);
    }
  });

  it('a form value the CRM would refuse is refused by LOS itself (400 with field errors), and nothing is saved or pushed', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '011001' } }, 'address.pincode'],
      [{ firstName: 'अमित' }, 'firstName'],
      [{ email: 'asha..rao@example.com' }, 'email'],
      [{ aadhaarNumber: '23456789012a' }, 'aadhaarNumber'],
      [{ preferredTenure: 36.5 }, 'preferredTenure'],
      [{ gender: 'm' }, 'gender'],
      [{ existingLoans: [{ loanType: '', outstandingAmount: 1000, emi: 100, tenure: 'monthly' }] }, 'existingLoans.0.loanType'],
      [{ existingLoans: [{ loanType: 'car', outstandingAmount: 1000, emi: 100, tenure: 'weekly' }] }, 'existingLoans.0.tenure'],
      [{ collateral: { propertyType: 'boat', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: 'x' } }, 'collateral.propertyType'],
      [{ phoneNumber: '98765' }, 'phoneNumber'],
    ];
    const before = await Application.countDocuments();
    for (const [override, field] of cases) {
      const { res, body } = await submit(override);
      expect(res.status).toBe(400);
      expect(body.errors).toHaveProperty([field]);
      expect(body.error).toMatch(/^Validation failed: /);
    }
    expect(await Application.countDocuments()).toBe(before);
    expect(mockAfterTasks).toHaveLength(0);
    expect(crm.requests).toHaveLength(0);
  });
});
