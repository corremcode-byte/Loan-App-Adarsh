/**
 * Parity: LOS refuses an application exactly when the Lender CRM intake would.
 *
 * Each case goes through LOS's validateForCrm, and, after the real mapping
 * (crmClient.mapApplicationToCrmIntake), through the CRM's OWN validation code:
 * the same checks POST /leads/external-intake runs (validators.js for phone,
 * email, PAN, Aadhaar, amounts; intakeApplicant.js for every applicant field).
 *
 * Needs the CRM repo checked out next to this one (or CRM_REPO_PATH); skipped
 * otherwise, so LOS alone still builds.
 */
import fs from 'fs';
import path from 'path';
import { validateForCrm } from '@/lib/crmRules';
import { mapApplicationToCrmIntake, type LosApplicationForCrm } from '@/lib/crmClient';

const CRM_REPO = process.env.CRM_REPO_PATH || path.join(__dirname, '..', '..', '..', '..', 'crm-lender', 'CRM-lender');
const VALIDATORS = path.join(CRM_REPO, 'backend', 'shared', 'validation', 'validators.js');
const APPLICANT = path.join(CRM_REPO, 'backend', 'services', 'lead', 'utils', 'intakeApplicant.js');
const available = fs.existsSync(VALIDATORS) && fs.existsSync(APPLICANT);
const describeIfCrm = available ? describe : describe.skip;
if (!available) console.warn(`[crmRulesParity] skipped: CRM repo not found at ${CRM_REPO}`);

/** What the CRM intake controller checks, in its own code, for one intake body. */
function crmRefuses(body: Record<string, unknown>): string[] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const v = require(VALIDATORS);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { parseApplicantFields } = require(APPLICANT);
  const problems: string[] = [];
  if (!body.contactName || !body.phone) problems.push('contactName/phone');
  if (v.checkPhone(body.phone)) problems.push('phone');
  if (!v.isBlank(body.email) && v.checkEmail(body.email)) problems.push('email');
  if (!v.isBlank(body.pan) && v.checkPan(v.normalizePan(body.pan))) problems.push('pan');
  if (!v.isBlank(body.aadhaar) && v.checkAadhaar(v.normalizeText(body.aadhaar))) problems.push('aadhaar');
  if (body.cibilScore !== undefined && v.checkCibilScore(body.cibilScore)) problems.push('cibilScore');
  if (body.expectedLoanAmount !== undefined && v.checkNonNegativeAmount(Number(body.expectedLoanAmount), 'x')) problems.push('expectedLoanAmount');
  problems.push(...Object.keys(parseApplicantFields(body).errors));
  return problems;
}

const valid = (): LosApplicationForCrm & Record<string, unknown> => ({
  _id: '6650f1a2b3c4d5e6f7a8b9c0',
  phoneNumber: '9123456780', loanType: 'secured', firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: 'asha.rao@example.com',
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
  occupation: 'salaried', employerName: 'Infosys Ltd', monthlyIncome: 85000, yearsOfExperience: 7,
  hasExistingLoans: 'yes', existingLoans: [{ loanType: 'car', outstandingAmount: 120000, emi: 6500, tenure: 'monthly' }],
  collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
  loanAmount: 500000, loanPurpose: 'home-renovation', preferredTenure: 36, interestRate: 12, cibilScore: 760,
  expectedEMI: 16500, eligibilityScore: 72, eligibilityStatus: 'likely_approved',
});

const CASES: Array<[string, Record<string, unknown>]> = [
  ['valid', {}],
  ['pincode with a leading 0', { address: { street: 's', city: 'c', state: 'st', pincode: '011001' } }],
  ['5-digit pincode', { address: { street: 's', city: 'c', state: 'st', pincode: '41100' } }],
  ['Devanagari first name', { firstName: 'अमित' }],
  ['first name starting with a dot', { firstName: '.Asha' }],
  ['first name with an apostrophe', { firstName: "O'Brien" }],
  ['doubled dot in email', { email: 'asha..rao@example.com' }],
  ['underscore before @', { email: 'asha_@example.com' }],
  ['phone with +91', { phoneNumber: '+919123456780' }],
  ['PAN too long', { panNumber: 'ABCDE12345' }],
  ['Aadhaar with a letter', { aadhaarNumber: '23456789012a' }],
  ['DOB not YYYY-MM-DD', { dateOfBirth: '15/04/1990' }],
  ['DOB not a real day', { dateOfBirth: '1990-02-30' }],
  ['DOB in the future', { dateOfBirth: '2999-01-01' }],
  ['DOB before 1900', { dateOfBirth: '1899-12-31' }],
  ['tenure 36.4', { preferredTenure: 36.4 }],
  ['tenure 0', { preferredTenure: 0 }],
  ['tenure 601', { preferredTenure: 601 }],
  ['unknown loan type', { loanType: 'business_loan' }],
  ['unknown gender', { gender: 'm' }],
  ['divorced', { maritalStatus: 'divorced' }],
  ['unknown occupation', { occupation: 'self_employed' }],
  ['interest rate 101', { interestRate: 101 }],
  ['101 years of experience', { yearsOfExperience: 101 }],
  ['negative income', { monthlyIncome: -1 }],
  ['loan without a type', { existingLoans: [{ loanType: '', outstandingAmount: 1, emi: 1, tenure: 'monthly' }] }],
  ['weekly loan', { existingLoans: [{ loanType: 'car', outstandingAmount: 1, emi: 1, tenure: 'weekly' }] }],
  ['negative EMI', { existingLoans: [{ loanType: 'car', outstandingAmount: 1, emi: -1 }] }],
  ['boat collateral', { collateral: { propertyType: 'boat', estimatedValue: 1, ownershipStatus: 'self-owned', propertyAddress: 'x' } }],
  ['rented collateral', { collateral: { propertyType: 'land', estimatedValue: 1, ownershipStatus: 'rented', propertyAddress: 'x' } }],
  ['half-filled collateral', { collateral: { propertyType: 'land' } }],
  ['collateral on an unsecured loan (not sent)', { loanType: 'unsecured', collateral: { propertyType: 'boat' } }],
  ['CIBIL 250 (not sent)', { cibilScore: 250 }],
  ['no existing loans (none sent)', { hasExistingLoans: 'no', existingLoans: [{ loanType: '', outstandingAmount: 0, emi: 0 }] }],
];

/**
 * Where LOS is deliberately stricter than the CRM: values the mapping would
 * otherwise round or drop. A tenure that isn't whole months would be rounded;
 * a date of birth that isn't YYYY-MM-DD can't be read, so it would be left out
 * (and the CRM lead would then miss it for the LMS transfer). LOS refuses both
 * at the form instead.
 */
const LOS_STRICTER = new Set(['tenure 36.4', 'DOB not YYYY-MM-DD']);

describeIfCrm('LOS validation matches the CRM intake (CRM code checked out next to LOS)', () => {
  it.each(CASES)('%s: LOS refuses it exactly when the CRM would', (name, override) => {
    const app = { ...valid(), ...override } as LosApplicationForCrm;
    const losRefuses = Object.keys(validateForCrm(app)).length > 0;
    const crmProblems = crmRefuses(mapApplicationToCrmIntake(app));
    if (LOS_STRICTER.has(name)) {
      expect({ losRefuses, crmProblems }).toEqual({ losRefuses: true, crmProblems: [] });
    } else {
      expect({ losRefuses, crmProblems: crmProblems.length > 0 ? crmProblems : 'none' }).toEqual({
        losRefuses: crmProblems.length > 0,
        crmProblems: crmProblems.length > 0 ? crmProblems : 'none',
      });
    }
  });

  it('every CASES entry that the CRM refuses is one LOS also refuses before submit (sanity: the table is not all-valid)', () => {
    const refusedByCrm = CASES.filter(([, o]) => crmRefuses(mapApplicationToCrmIntake({ ...valid(), ...o } as LosApplicationForCrm)).length > 0);
    expect(refusedByCrm.length).toBeGreaterThan(20);
  });
});
