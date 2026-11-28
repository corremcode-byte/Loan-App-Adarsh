/**
 * src/lib/crmRules.ts and the form steps that use it (formValidation.ts): LOS
 * refuses what the Lender CRM intake would refuse, so no CRM validation error
 * can happen after submit (LOS has no admin panel to show one).
 */
import { validateForCrm, isCrmFirstName, isCrmEmail, isCrmPincode, isCrmAadhaar, isCrmDateOfBirth, isWholeMonths, isCrmPan, isCrmPhone } from '@/lib/crmRules';
import { validateFormStep } from '@/lib/formValidation';
import type { ApplicationFormData } from '@/types';

const valid = () => ({
  phoneNumber: '9123456780', loanType: 'secured', firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: 'asha.rao@example.com',
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
  occupation: 'salaried', employerName: 'Infosys Ltd', monthlyIncome: 85000, yearsOfExperience: 7,
  hasExistingLoans: 'yes', existingLoans: [{ loanType: 'car', outstandingAmount: 120000, emi: 6500, tenure: 'monthly' }],
  collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' },
  loanAmount: 500000, loanPurpose: 'home-renovation', preferredTenure: 36, interestRate: 12, cibilScore: 760,
});

describe('validateForCrm (server side, POST /api/applications)', () => {
  it('a full valid application passes', () => {
    expect(validateForCrm(valid())).toEqual({});
  });

  it.each([
    ['address.pincode', { address: { ...valid().address, pincode: '011001' } }],
    ['address.pincode', { address: { ...valid().address, pincode: '41100' } }],
    ['address.street', { address: { ...valid().address, street: '' } }],
    ['firstName', { firstName: 'अमित' }],
    ['firstName', { firstName: '.Asha' }],
    ['firstName', { firstName: '' }],
    ['email', { email: 'asha..rao@example.com' }],
    ['email', { email: 'asha@example' }],
    ['panNumber', { panNumber: 'ABCDE12345' }],
    ['aadhaarNumber', { aadhaarNumber: '23456789012a' }],
    ['phoneNumber', { phoneNumber: '+919123456780' }],
    ['dateOfBirth', { dateOfBirth: '15/04/1990' }],
    ['dateOfBirth', { dateOfBirth: '1990-02-30' }],
    ['dateOfBirth', { dateOfBirth: '2999-01-01' }],
    ['dateOfBirth', { dateOfBirth: '1899-12-31' }],
    ['preferredTenure', { preferredTenure: 36.5 }],
    ['preferredTenure', { preferredTenure: 0 }],
    ['loanType', { loanType: 'business_loan' }],
    ['gender', { gender: 'm' }],
    ['maritalStatus', { maritalStatus: 'engaged' }],
    ['occupation', { occupation: 'self_employed' }],
    ['interestRate', { interestRate: 101 }],
    ['yearsOfExperience', { yearsOfExperience: 101 }],
    ['monthlyIncome', { monthlyIncome: -1 }],
    ['existingLoans.0.loanType', { existingLoans: [{ loanType: '', outstandingAmount: 1, emi: 1, tenure: 'monthly' }] }],
    ['existingLoans.0.tenure', { existingLoans: [{ loanType: 'car', outstandingAmount: 1, emi: 1, tenure: 'weekly' }] }],
    ['existingLoans.0.emi', { existingLoans: [{ loanType: 'car', outstandingAmount: 1, emi: -5 }] }],
    ['collateral.propertyType', { collateral: { ...valid().collateral, propertyType: 'boat' } }],
    ['collateral.ownershipStatus', { collateral: { ...valid().collateral, ownershipStatus: 'rented' } }],
    ['collateral.estimatedValue', { collateral: { propertyType: 'land' } }],
  ])('refuses a bad %s', (field, override) => {
    const errors = validateForCrm({ ...valid(), ...override });
    expect(errors).toHaveProperty([field]);
  });

  it('what is not sent to the CRM is not checked: loans when the applicant has none, collateral on an unsecured loan, an out-of-range CIBIL', () => {
    expect(validateForCrm({ ...valid(), hasExistingLoans: 'no', existingLoans: [{ loanType: '', outstandingAmount: 0, emi: 0 }] })).toEqual({});
    expect(validateForCrm({ ...valid(), loanType: 'unsecured', collateral: { propertyType: 'boat' } })).toEqual({});
    expect(validateForCrm({ ...valid(), cibilScore: 0 })).toEqual({});
    expect(validateForCrm({ ...valid(), cibilScore: 250 })).toEqual({});
  });

  it('reports every problem at once', () => {
    expect(Object.keys(validateForCrm({ ...valid(), gender: 'x', address: { ...valid().address, pincode: '0' }, preferredTenure: 1.5 })).sort())
      .toEqual(['address.pincode', 'gender', 'preferredTenure']);
  });

  it('a non-object body is refused', () => {
    expect(validateForCrm(null)).toHaveProperty('_');
  });
});

describe('the small CRM checks', () => {
  it('first name: English letters/digits, starting with a letter or digit', () => {
    expect(isCrmFirstName('E2E-Test')).toBe(true);
    expect(isCrmFirstName("O'Brien")).toBe(true);
    expect(isCrmFirstName('Rao (Jr.)')).toBe(true);
    expect(isCrmFirstName('Ánya')).toBe(false);
    expect(isCrmFirstName("'Asha")).toBe(false);
  });
  it('email, pincode, Aadhaar, PAN, phone, DOB, tenure', () => {
    expect(isCrmEmail('a.b+c@ex-ample.co.in')).toBe(true);
    expect(isCrmEmail('a_@example.com')).toBe(false);
    expect(isCrmPincode('110001')).toBe(true);
    expect(isCrmPincode('011001')).toBe(false);
    expect(isCrmAadhaar('2345 6789 0123')).toBe(true);
    expect(isCrmAadhaar('2345678901')).toBe(false);
    expect(isCrmPan('abcde1234f')).toBe(true);
    expect(isCrmPhone('9123456780')).toBe(true);
    expect(isCrmDateOfBirth('2000-02-29')).toBe(true);
    expect(isCrmDateOfBirth('2001-02-29')).toBe(false);
    expect(isWholeMonths(600)).toBe(true);
    expect(isWholeMonths(601)).toBe(false);
  });
});

describe('the form steps refuse the same values before submit', () => {
  const form = (overrides: Partial<ApplicationFormData> = {}) => ({ ...valid(), ...overrides } as unknown as ApplicationFormData);

  it('personal: a first name the CRM would refuse, and an email it would refuse', () => {
    expect(validateFormStep('personal', form({ firstName: 'अमित' })).firstName).toMatch(/English letters/);
    expect(validateFormStep('personal', form({ email: 'asha..rao@example.com' })).email).toBeDefined();
    expect(validateFormStep('personal', form())).toEqual({});
  });

  it('address: a pincode starting with 0', () => {
    expect(validateFormStep('address', form({ address: { ...valid().address, pincode: '011001' } })).pincode).toBeDefined();
    expect(validateFormStep('address', form()).pincode).toBeUndefined();
  });

  it('documents: an Aadhaar with a non-digit', () => {
    expect(validateFormStep('documents', form({ aadhaarNumber: '23456789012a' })).aadhaarNumber).toBeDefined();
    expect(validateFormStep('documents', form({ aadhaarNumber: '2345 6789 0123' })).aadhaarNumber).toBeUndefined();
  });

  it('financial: an existing loan without a type', () => {
    const errors = validateFormStep('financial', form({ existingLoans: [{ loanType: '', outstandingAmount: 1000, emi: 100, tenure: 'monthly' }] } as never));
    expect(errors.loanType_0).toBe('Loan type is required');
  });

  it('loan details: a tenure that is not whole months', () => {
    expect(validateFormStep('loan-details', form({ preferredTenure: 36.5 })).preferredTenure).toMatch(/whole number of months/);
  });
});
