/**
 * LIVE end-to-end: LOS dev server -> local Lender CRM. Skipped unless LIVE_E2E=1.
 *
 * Needs running locally:
 *   - the LOS dev server (LIVE_LOS_URL, default http://127.0.0.1:3100) with
 *     CRM_INTAKE_URL / CRM_INTAKE_API_KEY (and CRM_INTAKE_HMAC_SECRET if the
 *     CRM signs) and, for a remote dev database, ALLOW_REMOTE_DB=true;
 *   - the CRM gateway (LIVE_CRM_GATEWAY, default http://127.0.0.1:8000) with a
 *     CRM admin login (LIVE_CRM_ADMIN_EMAIL / LIVE_CRM_ADMIN_PASSWORD).
 * It reads the LOS application back from MONGODB_URI (LIVE_MONGODB_URI, or
 * .env.local) to find its CRM lead id.
 *
 * Test applications are marked firstName "E2E-Test" so they are easy to find and delete.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';

const LIVE = process.env.LIVE_E2E === '1';
const describeLive = LIVE ? describe : describe.skip;
jest.setTimeout(120_000);

const LOS = process.env.LIVE_LOS_URL || 'http://127.0.0.1:3100';
const CRM = process.env.LIVE_CRM_GATEWAY || 'http://127.0.0.1:8000';

function losMongoUri(): string {
  if (process.env.LIVE_MONGODB_URI) return process.env.LIVE_MONGODB_URI;
  const file = path.join(__dirname, '..', '..', '..', '.env.local');
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith('MONGODB_URI='));
  if (!line) throw new Error('MONGODB_URI not found in .env.local');
  return line.slice('MONGODB_URI='.length).trim();
}

let cookie = '';
async function crm(method: string, url: string, body?: unknown) {
  const res = await fetch(`${CRM}${url}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie?.includes('lender_crm_sid=')) cookie = setCookie.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}

describeLive('LIVE: an LOS application becomes an LMS-ready CRM lead', () => {
  const phone = `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`;
  const application = {
    phoneNumber: phone, isPhoneVerified: true, loanType: 'secured',
    firstName: 'E2E-Test', middleName: 'Live', lastName: 'Applicant',
    gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: `e2e.${phone}@example.com`,
    address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
    panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
    occupation: 'salaried', employerName: 'E2E Test Employer', monthlyIncome: 95000, yearsOfExperience: 6,
    hasExistingLoans: 'yes', existingLoans: [{ loanType: 'car', outstandingAmount: 150000, emi: 7000, tenure: 'monthly' }],
    collateral: { propertyType: 'residential', estimatedValue: 5000000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
    loanAmount: 750000, loanPurpose: 'home-renovation', preferredTenure: 48, interestRate: 12, expectedEMI: 0, cibilScore: 770,
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let stored: any;
  let losId: string;

  beforeAll(async () => {
    await mongoose.connect(losMongoUri());
  });
  afterAll(async () => { await mongoose.disconnect(); });

  it('POST /api/applications answers the applicant at once', async () => {
    const res = await fetch(`${LOS}/api/applications`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(application) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    losId = String(body.application._id);
  });

  it('after the response, the application is pushed and marked sent with the CRM lead id', async () => {
    const apps = mongoose.connection.collection('applications');
    for (let i = 0; i < 40; i++) {
      stored = await apps.findOne({ _id: new mongoose.Types.ObjectId(losId) });
      if (stored?.crmSyncStatus === 'sent' || stored?.crmSyncStatus === 'failed') break;
      await new Promise((r) => setTimeout(r, 500));
    }
    expect(stored.crmLastError).toBe('');
    expect(stored.crmSyncStatus).toBe('sent');
    expect(stored.crmLeadId).toMatch(/^[0-9a-f-]{36}$/);
    expect(stored.cibilScore).toBe(770);
    expect(stored.existingLoans[0].tenure).toBe('monthly');
  });

  it('the CRM lead holds the same data', async () => {
    const login = await crm('POST', '/auth/login', { identifier: process.env.LIVE_CRM_ADMIN_EMAIL, password: process.env.LIVE_CRM_ADMIN_PASSWORD });
    expect(login.status).toBe(200);
    const { status, body } = await crm('GET', `/leads/${stored.crmLeadId}`);
    expect(status).toBe(200);
    expect(body.lead).toMatchObject({
      source: 'LOS', external_source: 'LOS', external_id: losId,
      first_name: 'E2E-Test', middle_name: 'Live', last_name: 'Applicant',
      gender: 'female', date_of_birth: '1990-04-15', marital_status: 'married',
      address_street: '12 MG Road', address_city: 'Pune', address_state: 'Maharashtra', address_pincode: '411001',
      occupation: 'salaried', employer_name: 'E2E Test Employer', loan_purpose: 'home-renovation',
      preferred_tenure_months: 48, lms_loan_category: 'secured', cibil_score: 770,
      existing_loans: application.existingLoans, collateral: application.collateral,
    });
    expect(Number(body.lead.monthly_income)).toBe(95000);
    expect(Number(body.lead.expected_loan_amount)).toBe(750000);
    expect(Number(body.lead.interest_rate)).toBe(12);
    const kyc = await crm('GET', `/leads/${stored.crmLeadId}/kyc`);
    expect(kyc.body).toMatchObject({ pan: true, aadhaar: true });
  });

  it('the CRM lead shows the LOS eligibility as real fields (score, status, expected EMI), not as notes', async () => {
    const { body } = await crm('GET', `/leads/${stored.crmLeadId}`);
    expect(Number(body.lead.los_eligibility_score)).toBe(stored.eligibilityScore);
    expect(body.lead.los_eligibility_status).toBe(stored.eligibilityStatus);
    expect(Number(body.lead.los_expected_emi)).toBeCloseTo(stored.expectedEMI, 2);
    expect(body.lead.notes || '').not.toMatch(/LOS eligibility/);
    // ...and the lead list can filter on it.
    const list = await crm('GET', `/leads?losEligibilityStatus=${stored.eligibilityStatus}&search=E2E-Test&page=1&pageSize=200`);
    expect(list.body.leads.map((l: { id: string }) => l.id)).toContain(stored.crmLeadId);
  });

  it('the CRM readiness check shows missingFields: []', async () => {
    const { status, body } = await crm('GET', `/loan-servicing/leads/${stored.crmLeadId}/readiness`);
    expect(status).toBe(200);
    expect(body.missingFields).toEqual([]);
    expect(body.ready).toBe(true);
  });

  it('the cron retry finds nothing left to do for it', async () => {
    const res = await fetch(`${LOS}/api/integrations/crm/retry`, { method: 'POST', headers: { 'x-cron-secret': String(process.env.CRM_RETRY_CRON_SECRET) } });
    expect(res.status).toBe(200);
    const again = await mongoose.connection.collection('applications').findOne({ _id: new mongoose.Types.ObjectId(losId) });
    expect(again?.crmSyncStatus).toBe('sent');
    expect(again?.crmLeadId).toBe(stored.crmLeadId);
  });

  it('the status route needs the secret, counts it as sent, and carries no personal data', async () => {
    expect((await fetch(`${LOS}/api/integrations/crm/status`)).status).toBe(401);
    const res = await fetch(`${LOS}/api/integrations/crm/status`, { headers: { 'x-cron-secret': String(process.env.CRM_RETRY_CRON_SECRET) } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.counts.sent).toBeGreaterThanOrEqual(1);
    const text = JSON.stringify(body);
    for (const personal of ['E2E-Test', 'Applicant', application.email, application.panNumber, 'MG Road']) expect(text).not.toContain(personal);
  });
});

describeLive('LIVE: the LOS admin panel is gone', () => {
  it.each([
    ['GET', '/admin'],
    ['GET', '/admin/login'],
    ['GET', '/admin/dashboard'],
    ['GET', '/api/applications'],
    ['GET', '/api/applications/6650f1a2b3c4d5e6f7a8b9c0'],
    ['PATCH', '/api/applications/6650f1a2b3c4d5e6f7a8b9c0'],
    ['DELETE', '/api/applications/6650f1a2b3c4d5e6f7a8b9c0'],
    ['GET', '/api/admin/members'],
    ['POST', '/api/admin/members'],
    ['GET', '/api/seed'],
    ['GET', '/api/auth/session'],
  ])('%s %s answers 404', async (method, url) => {
    const res = await fetch(`${LOS}${url}`, { method, redirect: 'manual' });
    expect(res.status).toBe(404);
  });

  it('the public pages are up and link nowhere near /admin', async () => {
    for (const url of ['/', '/apply', '/thank-you', '/emi-calculator']) {
      const res = await fetch(`${LOS}${url}`);
      expect(res.status).toBe(200);
      expect(await res.text()).not.toMatch(/href="\/admin/);
    }
  });

  it('the one-application retry needs the secret now (no admin session exists)', async () => {
    const res = await fetch(`${LOS}/api/applications/6650f1a2b3c4d5e6f7a8b9c0/crm-sync`, { method: 'POST' });
    expect(res.status).toBe(401);
  });
});
