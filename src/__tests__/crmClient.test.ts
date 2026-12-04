/**
 * src/lib/crmClient.ts: the mapping to the CRM intake contract
 * (crm-lender/CRM-lender/docs/EXTERNAL_INTAKE.md) and how each CRM answer is
 * classified. No database, no network: fetch is a stand-in.
 */
import crypto from 'crypto';
import { mapApplicationToCrmIntake, pushToCrm, signBody, toIsoDay, scrubPersonalData, getCrmConfig, type LosApplicationForCrm } from '@/lib/crmClient';

const app = (overrides: Partial<LosApplicationForCrm> = {}): LosApplicationForCrm => ({
  _id: '6650f1a2b3c4d5e6f7a8b9c0',
  phoneNumber: '9123456780',
  loanType: 'secured',
  firstName: 'Asha', middleName: 'K', lastName: 'Rao',
  gender: 'female',
  dateOfBirth: new Date('1990-04-15'), // how Mongo hands it back: UTC midnight
  maritalStatus: 'married',
  email: 'asha.rao@example.com',
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'abcde1234f',
  aadhaarNumber: '2345 6789 0123',
  occupation: 'salaried',
  employerName: 'Infosys Ltd',
  monthlyIncome: 85000,
  yearsOfExperience: 7,
  hasExistingLoans: 'yes',
  existingLoans: [{ loanType: 'car', outstandingAmount: 120000, emi: 6500, tenure: 'monthly' }],
  collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
  loanAmount: 500000,
  loanPurpose: 'home-renovation',
  preferredTenure: 36,
  interestRate: 11.5,
  cibilScore: 760,
  expectedEMI: 16500,
  eligibilityScore: 72,
  eligibilityStatus: 'likely_approved',
  orgUid: '0578570A-D049-4F4A-99B4-D1B3DEA67E20',
  ...overrides,
});

describe('mapApplicationToCrmIntake: the exact CRM intake contract', () => {
  it('produces exactly the documented fields and values', () => {
    expect(mapApplicationToCrmIntake(app())).toEqual({
      externalId: '6650f1a2b3c4d5e6f7a8b9c0',
      orgUid: '0578570a-d049-4f4a-99b4-d1b3dea67e20', // P6: the org, lowercase
      contactName: 'Asha K Rao',
      phone: '9123456780',
      email: 'asha.rao@example.com',
      pan: 'ABCDE1234F',
      aadhaar: '234567890123',
      expectedLoanAmount: 500000,
      cibilScore: 760,
      loanType: 'secured',
      firstName: 'Asha',
      middleName: 'K',
      lastName: 'Rao',
      gender: 'female',
      dateOfBirth: '1990-04-15',
      maritalStatus: 'married',
      address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
      occupation: 'salaried',
      employerName: 'Infosys Ltd',
      monthlyIncome: 85000,
      yearsOfExperience: 7,
      loanPurpose: 'home-renovation',
      preferredTenure: 36,
      interestRate: 11.5,
      existingLoans: [{ loanType: 'car', outstandingAmount: 120000, emi: 6500, tenure: 'monthly' }],
      collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
      losEligibilityScore: 72,
      losEligibilityStatus: 'likely_approved',
      losExpectedEmi: 16500,
    });
  });

  it('sends the LOS eligibility as the CRM fields (contract v3), never as text in notes', () => {
    const p = mapApplicationToCrmIntake(app());
    expect(p).not.toHaveProperty('notes');
    expect(mapApplicationToCrmIntake(app({ eligibilityStatus: 'pending', eligibilityScore: 0, expectedEMI: 0 }))).toMatchObject({ losEligibilityScore: 0, losEligibilityStatus: 'pending' });
    expect(mapApplicationToCrmIntake(app({ expectedEMI: 0 }))).not.toHaveProperty('losExpectedEmi');
    expect(mapApplicationToCrmIntake(app({ expectedEMI: 16543.678 })).losExpectedEmi).toBe(16543.68);
    expect(mapApplicationToCrmIntake(app({ eligibilityStatus: 'weird' }))).not.toHaveProperty('losEligibilityStatus');
    expect(mapApplicationToCrmIntake(app({ eligibilityScore: 140 }))).not.toHaveProperty('losEligibilityScore');
  });

  it('uses the CRM names, never the LMS ones', () => {
    const p = mapApplicationToCrmIntake(app());
    for (const lmsName of ['panNumber', 'aadhaarNumber', 'loanAmount', 'phoneNumber', 'externalSource']) expect(p).not.toHaveProperty(lmsName);
  });

  it('dateOfBirth is always YYYY-MM-DD', () => {
    expect(mapApplicationToCrmIntake(app({ dateOfBirth: '1990-04-15' })).dateOfBirth).toBe('1990-04-15');
    expect(mapApplicationToCrmIntake(app({ dateOfBirth: '1990-04-15T00:00:00.000Z' })).dateOfBirth).toBe('1990-04-15');
    expect(toIsoDay(new Date(Date.UTC(1985, 11, 31)))).toBe('1985-12-31');
  });

  it('preferredTenure is a whole number of months', () => {
    expect(mapApplicationToCrmIntake(app({ preferredTenure: 36.4 })).preferredTenure).toBe(36);
    expect(Number.isInteger(mapApplicationToCrmIntake(app({ preferredTenure: 59.6 })).preferredTenure)).toBe(true);
  });

  it('leaves out what the applicant did not give, never sending empty values', () => {
    const p = mapApplicationToCrmIntake(app({ middleName: '', hasExistingLoans: 'no', existingLoans: [], cibilScore: 0, loanType: 'unsecured', employerName: '' }));
    expect(p.contactName).toBe('Asha Rao');
    for (const key of ['middleName', 'existingLoans', 'cibilScore', 'collateral', 'employerName', 'businessIdentifier']) expect(p).not.toHaveProperty(key);
    expect(Object.values(p).some((v) => v === null || v === '')).toBe(false);
  });

  it('sends collateral only for a secured loan, and the GSTIN only for a business applicant', () => {
    expect(mapApplicationToCrmIntake(app({ loanType: 'unsecured' }))).not.toHaveProperty('collateral');
    expect(mapApplicationToCrmIntake(app({ occupation: 'business', gstinNumber: '27aapfu0939f1zv' })).businessIdentifier).toBe('27AAPFU0939F1ZV');
    expect(mapApplicationToCrmIntake(app({ gstinNumber: '27AAPFU0939F1ZV' }))).not.toHaveProperty('businessIdentifier');
  });

  it('ignores existingLoans when the applicant said they have none', () => {
    expect(mapApplicationToCrmIntake(app({ hasExistingLoans: 'no' }))).not.toHaveProperty('existingLoans');
  });
});

const response = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('pushToCrm', () => {
  const config = { url: 'http://crm.test/leads/external-intake', apiKey: 'k'.repeat(48) };

  it('signing off: only x-api-key, no signature headers', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(201, { lead: { id: 'L1' }, autoRejected: false, alreadyExisted: false }));
    await pushToCrm({ externalId: 'a' }, config, { fetchImpl });
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'x-api-key': config.apiKey });
    expect(init.method).toBe('POST');
  });

  it('signing on: x-timestamp + x-signature = hex HMAC-SHA256(secret, "<ts>.<exact body>")', async () => {
    const secret = crypto.randomBytes(32).toString('hex');
    const fetchImpl = jest.fn().mockResolvedValue(response(201, { lead: { id: 'L1' } }));
    await pushToCrm({ externalId: 'a', contactName: 'Asha' }, { ...config, hmacSecret: secret }, { fetchImpl, now: () => 1_764_150_000_123 });
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.headers['x-timestamp']).toBe('1764150000');
    const expected = crypto.createHmac('sha256', secret).update(`1764150000.${init.body}`).digest('hex');
    expect(init.headers['x-signature']).toBe(expected);
    expect(signBody(secret, '1764150000', init.body)).toBe(expected);
  });

  it('201 and 200 alreadyExisted are both successes', async () => {
    const created = await pushToCrm({}, config, { fetchImpl: async () => response(201, { lead: { id: 'L1' }, alreadyExisted: false }) });
    const again = await pushToCrm({}, config, { fetchImpl: async () => response(200, { lead: { id: 'L1' }, alreadyExisted: true }) });
    expect(created).toEqual({ ok: true, leadId: 'L1', alreadyExisted: false, autoRejected: false });
    expect(again).toEqual({ ok: true, leadId: 'L1', alreadyExisted: true, autoRejected: false });
  });

  it('400/422 validation errors are not retryable and keep the field errors', async () => {
    const r = await pushToCrm({}, config, {
      fetchImpl: async () => response(400, { error: 'Validation failed: gender', errors: { gender: ['The gender field must be one of: male, female, other.'] } }),
    });
    expect(r).toMatchObject({ ok: false, retryable: false, status: 400, fieldErrors: { gender: ['The gender field must be one of: male, female, other.'] } });
    const plain = await pushToCrm({}, config, { fetchImpl: async () => response(422, { error: 'externalId is required' }) });
    expect(plain).toMatchObject({ ok: false, retryable: false, fieldErrors: { _: ['externalId is required'] } });
  });

  it('5xx, 429, 401 and network failures are retryable; 429 keeps Retry-After', async () => {
    expect(await pushToCrm({}, config, { fetchImpl: async () => response(503, {}) })).toMatchObject({ ok: false, retryable: true, status: 503 });
    expect(await pushToCrm({}, config, { fetchImpl: async () => response(429, {}, { 'retry-after': '90' }) })).toMatchObject({ retryable: true, retryAfterSeconds: 90 });
    expect(await pushToCrm({}, config, { fetchImpl: async () => response(401, { reason: 'bad-signature' }) })).toMatchObject({ retryable: true, error: expect.stringContaining('bad-signature') });
    const down = await pushToCrm({}, config, { fetchImpl: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } });
    expect(down).toEqual({ ok: false, retryable: true, error: 'CRM unreachable (ECONNREFUSED)' });
  });

  it('times out after the configured limit (10 s by default)', async () => {
    const hang: typeof fetch = (_url, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))));
    const r = await pushToCrm({}, config, { fetchImpl: hang as never, timeoutMs: 50 });
    expect(r).toMatchObject({ ok: false, retryable: true, error: expect.stringContaining('timeout') });
  });

  it('never stores applicant data in error text', () => {
    expect(scrubPersonalData('bad asha.rao@example.com 9123456780 ABCDE1234F 2345 6789 0123')).toBe('bad [email] [number] [pan] [number]');
  });

  it('getCrmConfig needs both the URL and the key; the signing secret is optional', () => {
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
    expect(getCrmConfig(env({}))).toBeNull();
    expect(getCrmConfig(env({ CRM_INTAKE_URL: 'http://x' }))).toBeNull();
    expect(getCrmConfig(env({ CRM_INTAKE_URL: 'http://x', CRM_INTAKE_API_KEY: 'k' }))).toEqual({ url: 'http://x', apiKey: 'k', hmacSecret: undefined });
    expect(getCrmConfig(env({ CRM_INTAKE_URL: 'http://x', CRM_INTAKE_API_KEY: 'k', CRM_INTAKE_HMAC_SECRET: 's' }))?.hmacSecret).toBe('s');
  });
});
