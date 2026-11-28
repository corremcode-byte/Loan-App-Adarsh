/**
 * The Lender CRM intake's validation rules (crm-lender/CRM-lender:
 * backend/services/lead/utils/intakeApplicant.js and
 * backend/shared/validation/validators.js; contract docs/EXTERNAL_INTAKE.md),
 * applied in LOS before an application is accepted.
 *
 * LOS has no admin panel, so nobody would ever see a CRM validation error.
 * Instead, anything the CRM would refuse is refused here, at the form (each
 * step, via formValidation.ts) and again in POST /api/applications. Keep these
 * in step with the CRM: src/__tests__/crmRulesParity.test.ts compares them
 * against the CRM's own code when that repo is checked out next to this one.
 *
 * Pure, no Node APIs: used by the browser form and the server alike.
 */

// --- The CRM's own patterns, copied exactly ---------------------------------
/** CRM first name (intakeApplicant NAME_RE): starts with a letter or digit; then letters, digits, space . , ' ( ) & - */
export const CRM_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 .,'()&-]*$/;
/** CRM email (validators.js EMAIL_RE). */
export const CRM_EMAIL_RE = /^(?=.{3,254}$)(?=[^@]{1,64}@)[A-Za-z0-9]+(?:[._%+-][A-Za-z0-9]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
export const CRM_PHONE_RE = /^\d{10}$/;
export const CRM_PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const CRM_AADHAAR_RE = /^\d{12}$/;
/** 6 digits, not starting with 0. */
export const CRM_PINCODE_RE = /^[1-9]\d{5}$/;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const CRM_ENUMS = {
  loanType: ['secured', 'unsecured'],
  gender: ['male', 'female', 'other'],
  maritalStatus: ['single', 'married', 'divorced', 'widowed'],
  occupation: ['salaried', 'self-employed', 'business', 'retired'],
  existingLoanTenure: ['monthly', 'quarterly', 'half-yearly', 'yearly'],
  propertyType: ['residential', 'commercial', 'land', 'vehicle', 'gold', 'other'],
  ownershipStatus: ['self-owned', 'co-owned', 'parental'],
} as const;

export const CRM_LIMITS = {
  textMax: 255,
  propertyAddressMax: 1000,
  maxAmount: 999_999_999_999,
  yearsOfExperienceMax: 100,
  interestRateMax: 100,
  tenureMonthsMin: 1,
  tenureMonthsMax: 600,
  existingLoansMax: 20,
  cibilMin: 300,
  cibilMax: 900,
} as const;

// --- Small checks, shared with the form's step validation -------------------
export const isCrmFirstName = (v: string) => CRM_NAME_RE.test(v.trim()) && v.trim().length <= CRM_LIMITS.textMax;
export const isCrmEmail = (v: string) => CRM_EMAIL_RE.test(v.trim());
export const isCrmPincode = (v: string) => CRM_PINCODE_RE.test(String(v).trim());
export const isCrmAadhaar = (v: string) => CRM_AADHAAR_RE.test(String(v).replace(/\s/g, ''));
export const isCrmPan = (v: string) => CRM_PAN_RE.test(String(v).trim().toUpperCase());
export const isCrmPhone = (v: string) => CRM_PHONE_RE.test(String(v).trim());

/** A real calendar day written YYYY-MM-DD, in the past, not before 1900-01-01. */
export function isCrmDateOfBirth(value: unknown, today: Date = new Date()): boolean {
  const m = typeof value === 'string' ? ISO_DAY_RE.exec(value.trim()) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const real = d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  return real && d <= today && d >= new Date(Date.UTC(1900, 0, 1));
}

export const isWholeMonths = (v: unknown) =>
  Number.isInteger(Number(v)) && Number(v) >= CRM_LIMITS.tenureMonthsMin && Number(v) <= CRM_LIMITS.tenureMonthsMax;

const isNum = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
const isText = (v: unknown, max: number = CRM_LIMITS.textMax) => typeof v === 'string' && v.trim() !== '' && v.trim().length <= max;
const oneOf = (list: readonly string[], v: unknown) => typeof v === 'string' && list.includes(v);

/**
 * Everything POST /api/applications sends on to the CRM, checked with the CRM's
 * rules. Returns { field: message }; empty when the CRM will accept it. Field
 * names are the LOS form's (address.pincode, existingLoans.0.loanType, ...).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateForCrm(data: any, { today = new Date() }: { today?: Date } = {}): Record<string, string> {
  const e: Record<string, string> = {};
  if (!data || typeof data !== 'object') return { _: 'The application must be a JSON object.' };

  if (!isCrmPhone(String(data.phoneNumber ?? ''))) e.phoneNumber = 'Phone number must be exactly 10 digits.';
  if (!oneOf(CRM_ENUMS.loanType, data.loanType)) e.loanType = 'Loan type must be secured or unsecured.';

  if (typeof data.firstName !== 'string' || !isCrmFirstName(data.firstName)) {
    e.firstName = "First name must start with a letter or digit and use only English letters, digits, spaces and . , ' ( ) & -";
  }
  for (const f of ['middleName', 'lastName'] as const) {
    if (data[f] !== undefined && data[f] !== null && data[f] !== '' && !isText(data[f])) e[f] = `${f === 'middleName' ? 'Middle' : 'Last'} name is too long.`;
  }
  if (!oneOf(CRM_ENUMS.gender, data.gender)) e.gender = 'Gender must be male, female or other.';
  if (!isCrmDateOfBirth(data.dateOfBirth, today)) e.dateOfBirth = 'Date of birth must be a real past date written YYYY-MM-DD.';
  if (!oneOf(CRM_ENUMS.maritalStatus, data.maritalStatus)) e.maritalStatus = 'Marital status must be single, married, divorced or widowed.';
  if (typeof data.email !== 'string' || !isCrmEmail(data.email)) e.email = 'Enter a valid email address (e.g. name@example.com).';

  const a = data.address;
  if (!a || typeof a !== 'object') {
    e.address = 'Address is required.';
  } else {
    if (!isText(a.street)) e['address.street'] = 'Street is required (at most 255 characters).';
    if (!isText(a.city)) e['address.city'] = 'City is required (at most 255 characters).';
    if (!isText(a.state)) e['address.state'] = 'State is required (at most 255 characters).';
    if (!isCrmPincode(String(a.pincode ?? ''))) e['address.pincode'] = 'PIN code must be 6 digits and cannot start with 0.';
  }

  if (!isCrmPan(String(data.panNumber ?? ''))) e.panNumber = 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).';
  if (!isCrmAadhaar(String(data.aadhaarNumber ?? ''))) e.aadhaarNumber = 'Aadhaar must be exactly 12 digits.';

  if (!oneOf(CRM_ENUMS.occupation, data.occupation)) e.occupation = 'Occupation must be salaried, self-employed, business or retired.';
  if (data.employerName !== undefined && data.employerName !== '' && !isText(data.employerName)) e.employerName = 'Employer name is too long.';
  if (!isNum(data.monthlyIncome) || Number(data.monthlyIncome) < 0 || Number(data.monthlyIncome) > CRM_LIMITS.maxAmount) e.monthlyIncome = 'Monthly income must be a number of 0 or more.';
  if (data.yearsOfExperience !== undefined && data.yearsOfExperience !== null
    && (!isNum(data.yearsOfExperience) || Number(data.yearsOfExperience) < 0 || Number(data.yearsOfExperience) > CRM_LIMITS.yearsOfExperienceMax)) {
    e.yearsOfExperience = 'Years of experience must be between 0 and 100.';
  }

  if (!isNum(data.loanAmount) || Number(data.loanAmount) < 0) e.loanAmount = 'Loan amount must be a number of 0 or more.';
  if (!isText(data.loanPurpose)) e.loanPurpose = 'Loan purpose is required (at most 255 characters).';
  if (!isWholeMonths(data.preferredTenure)) e.preferredTenure = 'Tenure must be a whole number of months, 1 to 600.';
  if (data.interestRate !== undefined && data.interestRate !== null
    && (!isNum(data.interestRate) || Number(data.interestRate) < 0 || Number(data.interestRate) > CRM_LIMITS.interestRateMax)) {
    e.interestRate = 'Interest rate must be between 0 and 100.';
  }
  // cibilScore: not checked here. The CRM accepts 300-900 and crmClient leaves
  // any other value out of the push, so it can never cause a CRM rejection
  // (the form itself asks for 700+).

  const loans = data.hasExistingLoans === 'no' ? [] : data.existingLoans;
  if (loans !== undefined && loans !== null) {
    if (!Array.isArray(loans)) {
      e.existingLoans = 'Existing loans must be a list.';
    } else {
      if (loans.length > CRM_LIMITS.existingLoansMax) e.existingLoans = `At most ${CRM_LIMITS.existingLoansMax} existing loans.`;
      loans.forEach((l, i) => {
        if (!l || typeof l !== 'object') { e[`existingLoans.${i}`] = 'Each existing loan needs its details.'; return; }
        if (!isText(l.loanType)) e[`existingLoans.${i}.loanType`] = 'Loan type is required.';
        if (!isNum(l.outstandingAmount) || Number(l.outstandingAmount) < 0) e[`existingLoans.${i}.outstandingAmount`] = 'Outstanding amount must be 0 or more.';
        if (!isNum(l.emi) || Number(l.emi) < 0) e[`existingLoans.${i}.emi`] = 'EMI must be 0 or more.';
        if (l.tenure !== undefined && l.tenure !== null && l.tenure !== '' && !oneOf(CRM_ENUMS.existingLoanTenure, l.tenure)) {
          e[`existingLoans.${i}.tenure`] = 'How often must be monthly, quarterly, half-yearly or yearly.';
        }
      });
    }
  }

  // Collateral is sent for a secured loan only; once any part is given, all four are required.
  const c = data.collateral;
  const anyCollateral = c && typeof c === 'object' && ['propertyType', 'estimatedValue', 'ownershipStatus', 'propertyAddress'].some((k) => c[k] !== undefined && c[k] !== null && c[k] !== '' && c[k] !== 0);
  if (data.loanType === 'secured' && anyCollateral) {
    if (!oneOf(CRM_ENUMS.propertyType, c.propertyType)) e['collateral.propertyType'] = 'Property type is not one of the allowed values.';
    if (!isNum(c.estimatedValue) || Number(c.estimatedValue) < 0) e['collateral.estimatedValue'] = 'Estimated value must be 0 or more.';
    if (!oneOf(CRM_ENUMS.ownershipStatus, c.ownershipStatus)) e['collateral.ownershipStatus'] = 'Ownership must be self-owned, co-owned or parental.';
    if (!isText(c.propertyAddress, CRM_LIMITS.propertyAddressMax)) e['collateral.propertyAddress'] = 'Property address is required (at most 1000 characters).';
  }

  return e;
}
