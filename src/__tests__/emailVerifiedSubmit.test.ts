/**
 * POST /api/applications accepts an application only with a valid
 * verified-email token for the same email (the fake 123456 OTP and the
 * client-claimed isPhoneVerified are gone). On a throwaway in-memory MongoDB,
 * against a local fake CRM: the full flow from the OTP routes to the CRM lead
 * still works, and the CRM payload is unchanged.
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

let postApplication: (req: Request) => Promise<Response>;
let sendOtp: (req: Request) => Promise<Response>;
let verifyOtp: (req: Request) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Application: any;
let otp: typeof import('@/lib/otpCrypto');
let crm: FakeCrm;

const runAfterTasks = async () => { while (mockAfterTasks.length) await mockAfterTasks.shift()!(); };
const json = (path: string, body: unknown) => new Request(`http://localhost${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.${crypto.randomInt(0, 250)}.${crypto.randomInt(0, 250)}` }, body: JSON.stringify(body),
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

beforeAll(async () => {
  process.env.OTP_SIGNING_KEY = 'test-otp-signing-key-0123456789abcdef';
  await startMemoryMongo();
  crm = await startFakeCrm();
  Object.assign(process.env, { CRM_INTAKE_URL: crm.url, CRM_INTAKE_API_KEY: crm.apiKey, ALLOW_REMOTE_DB: 'false' });
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  ({ POST: postApplication } = await import('../app/api/applications/route'));
  ({ POST: sendOtp } = await import('../app/api/otp/email/send/route'));
  ({ POST: verifyOtp } = await import('../app/api/otp/email/verify/route'));
  Application = (await import('../models/Application')).default;
  otp = await import('../lib/otpCrypto');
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

describe('without a valid verified-email token: 401, nothing stored, nothing sent to the CRM', () => {
  const refused = async (body: Record<string, unknown>, reason: string) => {
    const before = await Application.countDocuments();
    const r = await submit(body);
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ code: 'EMAIL_NOT_VERIFIED', reason });
    expect(await Application.countDocuments()).toBe(before);
    await runAfterTasks();
    expect(crm.requests).toHaveLength(0);
  };

  it('no token (the old flow: isPhoneVerified true and a 123456 OTP)', () =>
    refused(form({ isPhoneVerified: true, otp: '123456', emailVerificationToken: undefined }), 'missing'));

  it('a made-up token', () => refused(form({ emailVerificationToken: 'abc.def' }), 'bad-signature'));

  it('an expired token', () => {
    const f = form();
    return refused({ ...f, emailVerificationToken: otp.signEmailToken(f.email as string, Date.now() - otp.EMAIL_TOKEN_TTL_MS - 1) }, 'expired');
  });

  it('a token for another email', () =>
    refused(form({ emailVerificationToken: otp.signEmailToken('someone.else@example.com') }), 'email-mismatch'));

  it('a valid token, but the email was changed afterwards', () => {
    const t = otp.signEmailToken('first@example.com');
    return refused(form({ email: 'second@example.com', emailVerificationToken: t }), 'email-mismatch');
  });

  it('also for a form already submitted (the token is checked first)', async () => {
    const f = form({ submissionKey: crypto.randomUUID() });
    expect((await submit(f)).status).toBe(200);
    const again = await submit({ ...f, emailVerificationToken: null });
    expect(again.status).toBe(401);
  });
});

it('with a valid token: stored as email-verified by the server; client claims and the token are not stored', async () => {
  const f = form({ email: 'Asha.Mixed@Example.com', isEmailVerified: false, isPhoneVerified: true, emailVerifiedAt: '2000-01-01' });
  const r = await submit({ ...f, emailVerificationToken: otp.signEmailToken('asha.mixed@example.com') });
  expect(r.status).toBe(200);
  const stored = await Application.findById(r.body.application._id).lean();
  expect(stored.isEmailVerified).toBe(true);
  expect(stored.isPhoneVerified).toBe(false);
  expect(new Date(stored.emailVerifiedAt).getFullYear()).toBeGreaterThan(2020);
  expect(JSON.stringify(stored)).not.toContain('emailVerificationToken');
});

it('end to end: OTP send → verify → submit → the CRM gets the lead, with the same payload fields as before', async () => {
  const f = form();
  const email = f.email as string;
  expect((await sendOtp(json('/api/otp/email/send', { email }))).status).toBe(200);
  const code = mockSent.filter((m) => m.to === email).at(-1)!.code;
  const v = await verifyOtp(json('/api/otp/email/verify', { email, otp: code }));
  expect(v.status).toBe(200);
  const { token } = await v.json();

  const r = await submit({ ...f, emailVerificationToken: token });
  expect(r.status).toBe(200);
  await runAfterTasks();

  const lead = crm.leads.get(String(r.body.application._id));
  expect(lead).toBeDefined();
  expect(lead!.body).toMatchObject({ email, phone: f.phoneNumber, contactName: 'Asha Rao' });
  // Nothing about the OTP or the token goes to the CRM.
  const sent = crm.requests.map((q) => q.raw).join('\n');
  expect(sent).not.toMatch(/emailVerificationToken|isEmailVerified|isPhoneVerified|emailVerifiedAt/);
  expect(sent).not.toContain(token);
  // The documents followed the lead, as before.
  expect(crm.requests.filter((q) => q.path.endsWith('/documents')).length).toBeGreaterThan(0);
});
