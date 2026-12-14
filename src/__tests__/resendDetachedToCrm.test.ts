/**
 * scripts/resendDetachedToCrm.mjs, the LOS half of the 14 Dec 2026 backfill:
 * an application the CRM had attached to another application's open lead
 * (LOS shows it "sent" with the other lead's id) is put back to "pending",
 * and the normal CRM retry then gives it its own lead, with the documents LOS
 * still holds. The real script (a child process) on a throwaway MongoDB, the
 * real cron route and a fake CRM. Never .env.local's database.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';
import { startFakeCrm, type FakeCrm } from './helpers/fakeCrm';
import { applicationRequest } from './helpers/documents';

jest.setTimeout(120_000);

const mockAfterTasks: Array<() => Promise<unknown>> = [];
jest.mock('@/lib/afterResponse', () => ({
  runAfterResponse: jest.fn((_name: string, task: () => Promise<unknown>) => { mockAfterTasks.push(task); }),
}));
type Handler = (req: Request) => Promise<Response>;
let postApplication: Handler;
let postRetry: Handler;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Application: any;
let crm: FakeCrm;
const CRON_SECRET = crypto.randomBytes(24).toString('hex');
const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'resendDetachedToCrm.mjs');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'los-resend-'));

const runAfterTasks = async () => { while (mockAfterTasks.length) await mockAfterTasks.shift()!(); };
const cron = () => postRetry(new Request('http://localhost/api/integrations/crm/retry', { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } }));
const script = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], {
  // An empty cwd: no .env.local is ever loaded; the throwaway database comes from MONGODB_URI.
  cwd: work, encoding: 'utf8', env: { ...process.env, MONGODB_URI: process.env.MONGODB_URI },
});

const applicant = {
  phoneNumber: `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`,
  loanType: 'secured', firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: 'asha.rao@example.com',
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
  occupation: 'salaried', employerName: 'Acme', monthlyIncome: 90000, yearsOfExperience: 8,
  hasExistingLoans: 'no', existingLoans: [],
  collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
  preferredTenure: 36, interestRate: 12, expectedEMI: 0, cibilScore: 760,
};
const submit = async (overrides: Record<string, unknown>) => {
  const res = await postApplication(applicationRequest({ ...applicant, ...overrides }));
  const body = await res.json();
  if (!body.application?._id) throw new Error(`submit failed: ${JSON.stringify(body)}`);
  return String(body.application._id);
};

beforeAll(async () => {
  await startMemoryMongo();
  crm = await startFakeCrm();
  Object.assign(process.env, {
    CRM_INTAKE_URL: crm.url, CRM_INTAKE_API_KEY: crm.apiKey, CRM_RETRY_CRON_SECRET: CRON_SECRET, ALLOW_REMOTE_DB: 'false',
    LOS_KEEP_DOCS_AFTER_SYNC: 'true',
  });
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  ({ POST: postApplication } = await import('../app/api/applications/route'));
  ({ POST: postRetry } = await import('../app/api/integrations/crm/retry/route'));
  Application = (await import('../models/Application')).default;
  await (await import('../lib/mongodb')).default();
});

afterAll(async () => {
  delete process.env.LOS_KEEP_DOCS_AFTER_SYNC;
  await crm?.close();
  await stopMemoryMongo();
  fs.rmSync(work, { recursive: true, force: true });
});

it('a Bike Loan the CRM had attached to the Home Loan lead gets its own lead after the resend', async () => {
  const home = await submit({ loanAmount: 2500000, loanPurpose: 'home-purchase' });
  const bike = await submit({ loanAmount: 150000, loanPurpose: 'vehicle-purchase' });
  await runAfterTasks();
  const homeLead = (await Application.findById(home).lean()).crmLeadId;
  expect(homeLead).toBeTruthy();

  // The old CRM behaviour: the Bike Loan was answered with the Home Loan's lead and has no lead of its own.
  crm.leads.delete(bike);
  crm.documents.delete(bike);
  await Application.updateOne({ _id: bike }, { $set: { crmLeadId: homeLead, crmSyncStatus: 'sent' } });
  // One of its documents was already deleted from LOS after the push.
  const bikeApp = await Application.findById(bike).lean();
  const goneDocId = bikeApp.documents[0]._id;
  await Application.updateOne({ _id: bike, 'documents._id': goneDocId }, { $set: { 'documents.$.fileDeletedAt': new Date() } });

  // --find (read only) shows the shared lead.
  const found = script('--find');
  expect(found.status).toBe(0);
  expect(found.stdout).toContain(`lead ${homeLead}`);
  expect(found.stdout).toContain(bike);

  const idsFile = path.join(work, 'ids.txt');
  fs.writeFileSync(idsFile, `${bike}\n`);

  // Dry run changes nothing.
  const dry = script('--ids-file', idsFile);
  expect(dry.status).toBe(0);
  expect(dry.stdout).toContain('Dry run: 1 application(s) would be resent');
  expect((await Application.findById(bike).lean()).crmSyncStatus).toBe('sent');

  const applied = script('--ids-file', idsFile, '--apply');
  expect(applied.status).toBe(0);
  expect(fs.existsSync(`${idsFile}.los-backup.json`)).toBe(true);
  const reset = await Application.findById(bike).lean();
  expect(reset.crmSyncStatus).toBe('pending');
  expect(reset.crmLeadId).toBeNull();
  // Never applied twice.
  expect(script('--ids-file', idsFile, '--apply').status).toBe(1);

  // The normal cron run sends it: its own lead, and the documents LOS still holds.
  const summary = await (await cron()).json();
  expect(summary.sent ?? summary.leads?.sent).toBeTruthy();
  const after = await Application.findById(bike).lean();
  expect(after.crmSyncStatus).toBe('sent');
  expect(after.crmLeadId).toBe(crm.leads.get(bike)?.id);
  expect(after.crmLeadId).not.toBe(homeLead);
  const resentKinds = (crm.documents.get(bike) || []).map((d) => d.clientDocumentId).sort();
  const heldIds = bikeApp.documents.filter((d: { _id: unknown }) => String(d._id) !== String(goneDocId)).map((d: { clientDocumentId: string }) => d.clientDocumentId).sort();
  expect(resentKinds).toEqual(heldIds);
  // The Home Loan is untouched.
  expect((await Application.findById(home).lean()).crmLeadId).toBe(homeLead);
});

it('--restore undoes an apply that was not resent yet', async () => {
  const first = await submit({ loanAmount: 2500000, loanPurpose: 'home-purchase', phoneNumber: '9123456780' });
  const second = await submit({ loanAmount: 150000, loanPurpose: 'vehicle-purchase', phoneNumber: '9123456780' });
  await runAfterTasks();
  const firstLead = (await Application.findById(first).lean()).crmLeadId;
  await Application.updateOne({ _id: second }, { $set: { crmLeadId: firstLead, crmSyncStatus: 'sent' } });
  const before = await Application.findById(second).lean();

  const idsFile = path.join(work, 'restore-ids.txt');
  fs.writeFileSync(idsFile, `${second}\n`);
  expect(script('--ids-file', idsFile, '--apply').status).toBe(0);
  expect((await Application.findById(second).lean()).crmSyncStatus).toBe('pending');

  const restored = script('--restore', `${idsFile}.los-backup.json`);
  expect(restored.status).toBe(0);
  expect(restored.stdout).toContain('Restored 1 application(s)');
  const after = await Application.findById(second).lean();
  expect(after.crmSyncStatus).toBe('sent');
  expect(after.crmLeadId).toBe(firstLead);
  expect(after.documents.map((d: { crmSyncStatus: string }) => d.crmSyncStatus)).toEqual(before.documents.map((d: { crmSyncStatus: string }) => d.crmSyncStatus));
  expect(after.crmDetachedFromLeadId).toBeUndefined();
});
