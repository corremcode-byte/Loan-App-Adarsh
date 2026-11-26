/**
 * The same form submitted twice (E2E finding #1): the real POST
 * /api/applications on a throwaway in-memory MongoDB (never .env.local's
 * database), against a local fake CRM. One form = one submissionKey = one
 * application, one set of stored files and one CRM push, whether the second
 * submit comes later or at the same moment.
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

let postApplication: (req: Request) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Application: any;
let crm: FakeCrm;

const runAfterTasks = async () => { while (mockAfterTasks.length) await mockAfterTasks.shift()!(); };
const intakeRequests = () => crm.requests.filter((r) => !r.path.endsWith('/documents'));
const gridFsCount = async () => {
  const mongoose = (await import('mongoose')).default;
  return mongoose.connection.db!.collection('applicationDocuments.files').countDocuments();
};

const form = (overrides: Record<string, unknown> = {}) => ({
  phoneNumber: `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`,
  isPhoneVerified: true,
  loanType: 'unsecured',
  firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: 'asha.rao@example.com',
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
  return { res, body: await res.json() };
};

beforeAll(async () => {
  await startMemoryMongo();
  crm = await startFakeCrm();
  Object.assign(process.env, { CRM_INTAKE_URL: crm.url, CRM_INTAKE_API_KEY: crm.apiKey, ALLOW_REMOTE_DB: 'false' });
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  ({ POST: postApplication } = await import('../app/api/applications/route'));
  Application = (await import('../models/Application')).default;
  await (await import('../lib/mongodb')).default();
});

beforeEach(async () => {
  crm.mode = 'up';
  crm.documentsMode = 'up';
  crm.leads.clear();
  crm.documents.clear();
  crm.requests.length = 0;
  mockAfterTasks.length = 0;
  await Application.deleteMany({});
  const mongoose = (await import('mongoose')).default;
  await mongoose.connection.db!.collection('applicationDocuments.files').deleteMany({});
  await mongoose.connection.db!.collection('applicationDocuments.chunks').deleteMany({});
});

afterAll(async () => {
  await crm?.close();
  await stopMemoryMongo();
});

describe('submissionKey: one form, one application', () => {
  it('the same form sent again returns the stored application; nothing is stored or pushed twice', async () => {
    const body = form({ submissionKey: crypto.randomUUID() });
    const first = await submit(body);
    expect(first.res.status).toBe(200);

    // Before the push (which removes LOS's copies once the CRM has them).
    const second = await submit(body);
    expect(second.res.status).toBe(200);
    expect(second.body.success).toBe(true);
    expect(second.body.alreadySubmitted).toBe(true);
    expect(String(second.body.application._id)).toBe(String(first.body.application._id));
    // Ids and the outcome only: no applicant details for whoever holds the key.
    expect(second.body.application.panNumber).toBeUndefined();
    expect(second.body.application.firstName).toBeUndefined();
    expect(await Application.countDocuments()).toBe(1);
    expect(await gridFsCount()).toBe(3);
    expect(mockAfterTasks).toHaveLength(1);

    await runAfterTasks();
    expect(intakeRequests()).toHaveLength(1);
    // A resend after the push is answered the same way, and pushes nothing.
    const third = await submit(body);
    expect(third.body.alreadySubmitted).toBe(true);
    expect(mockAfterTasks).toHaveLength(0);
  });

  it('two submits of the same form at the same moment store one application', async () => {
    const body = form({ submissionKey: crypto.randomUUID() });
    const [a, b] = await Promise.all([submit(body), submit(body)]);
    expect([a.res.status, b.res.status]).toEqual([200, 200]);
    expect(String(a.body.application._id)).toBe(String(b.body.application._id));
    expect([a.body.alreadySubmitted, b.body.alreadySubmitted].filter(Boolean)).toHaveLength(1);
    expect(await Application.countDocuments()).toBe(1);
    // The loser's files were removed again.
    expect(await gridFsCount()).toBe(3);
    await runAfterTasks();
    expect(intakeRequests()).toHaveLength(1);
  });

  it('a key already used with another phone number is refused (409), and reveals nothing', async () => {
    const submissionKey = crypto.randomUUID();
    await submit(form({ submissionKey }));
    const other = await submit(form({ submissionKey }));
    expect(other.res.status).toBe(409);
    expect(other.body.application).toBeUndefined();
    expect(await Application.countDocuments()).toBe(1);
  });

  it('an invalid key is refused (400) before anything is stored', async () => {
    for (const submissionKey of ['short', 'has spaces in it here!', 'x'.repeat(65), 42]) {
      const { res, body } = await submit(form({ submissionKey }));
      expect(res.status).toBe(400);
      expect(body.errors).toEqual({ submissionKey: 'invalid' });
    }
    expect(await Application.countDocuments()).toBe(0);
    expect(await gridFsCount()).toBe(0);
  });

  it('without a key (an older client), each submit is a new application, as before', async () => {
    const body = form();
    await submit(body);
    await submit(body);
    expect(await Application.countDocuments()).toBe(2);
    const stored = await Application.find().lean();
    expect(stored.every((a: { submissionKey?: string }) => a.submissionKey === undefined)).toBe(true);
  });

  it('different keys from the same applicant are different applications (the CRM joins them to the open lead)', async () => {
    const phoneNumber = '9876500001';
    await submit(form({ phoneNumber, submissionKey: crypto.randomUUID() }));
    await submit(form({ phoneNumber, submissionKey: crypto.randomUUID() }));
    expect(await Application.countDocuments()).toBe(2);
  });
});
