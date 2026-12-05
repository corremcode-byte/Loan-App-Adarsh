import { ApplicationFormData, FormStep } from '@/types';
import { validateDOB, parseLocalDate, calendarAge } from './dobValidation';
// The Lender CRM's intake rules. Every application is sent to the CRM and LOS
// has no admin panel to show a CRM rejection, so each step also checks them.
import { isCrmFirstName, isCrmEmail, isCrmPincode, isCrmAadhaar, isCrmDateOfBirth, isWholeMonths, CRM_LIMITS } from './crmRules';

// ─── Character-set patterns ──────────────────────────────────────────────────

// Bug 16: Unicode-aware name pattern.
// \p{L} = Unicode letters (all scripts), \p{M} = combining marks (required for
// Devanagari/Tamil/Telugu vowel signs like "ा" which are category Mc, not L).
// Also allows spaces, apostrophes (O'Brien), hyphens (Singh-Patel), and periods (K.).
const NAME_PATTERN = /^[\p{L}\p{M}\s'\-.]+$/u;

// Bug 18: PAN — exactly 5 uppercase letters, 4 digits, 1 uppercase letter.
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

// Bug 17 / Bug 19: Address characters.
// Allows Unicode letters, digits, spaces, commas, hyphens, forward slashes,
// periods, #, &, apostrophes, and parentheses — covers all standard Indian
// address formats ("Flat #401, Sector 5/B, Near ABC School").
// Note: \# is invalid in Unicode mode; use literal # instead. \p{M} for combining marks.
const ADDRESS_PATTERN = /^[\p{L}\p{M}\d\s,\-.#&'()/]+$/u;

// Bug 17: City pattern — letters (including combining marks), spaces, hyphens, periods, ampersands.
// \p{M} included for the same reason as NAME_PATTERN. Ampersand for "Daman & Diu".
const CITY_PATTERN = /^[\p{L}\p{M}\s\-.&]+$/u;

// UAT fix: Email — allows common address formats (plus-addressing, subdomains, hyphens)
// while rejecting addresses with special characters like *, #, $, ^ in the local part or domain.
export const EMAIL_PATTERN = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;

// Rule: address fields (residential street, city, collateral property address) max 150 chars.
const COLLATERAL_ADDRESS_MAX_LENGTH = 150;
const STREET_MAX_LENGTH = 150;
const CITY_MAX_LENGTH = 150;

// Rule: name fields max 25 characters each.
const NAME_MAX_LENGTH = 25;

// Rule: employer/business name max 50 characters.
export const EMPLOYER_NAME_MAX_LENGTH = 50;

// Rule: monthly income max ₹5 crore (annual turnover equivalent: ₹60 crore).
const MAX_MONTHLY_INCOME = 5_00_00_000;

// Rule: loan amount max ₹100 crore.
const MAX_LOAN_AMOUNT = 1_00_00_00_000;

// Rule: outstanding amount per existing loan max ₹500 crore.
export const MAX_OUTSTANDING_AMOUNT = 5_00_00_00_000;

// ─── Main validation function ────────────────────────────────────────────────

/**
 * Pure client-side step validation.
 * Returns a map of fieldName → error message; empty map means the step is valid.
 */
export function validateFormStep(
  step: FormStep,
  formData: ApplicationFormData
): Record<string, string> {
  const errors: Record<string, string> = {};

  switch (step) {
    case 'personal': {
      // Bug 16: firstName required + character validation + max 25 chars
      if (!formData.firstName.trim()) {
        errors.firstName = 'First name is required';
      } else if (formData.firstName.trim().length > NAME_MAX_LENGTH) {
        errors.firstName = `First name must be ${NAME_MAX_LENGTH} characters or fewer`;
      } else if (!NAME_PATTERN.test(formData.firstName.trim())) {
        errors.firstName = 'First name can only contain letters, spaces, hyphens, and apostrophes';
      } else if (!isCrmFirstName(formData.firstName)) {
        // CRM rule: English letters (and digits), starting with a letter or digit.
        errors.firstName = 'First name must start with a letter and use English letters only';
      }

      // Bug 16: lastName — optional field but must be valid if provided, max 25 chars
      if (formData.lastName.trim()) {
        if (formData.lastName.trim().length > NAME_MAX_LENGTH) {
          errors.lastName = `Last name must be ${NAME_MAX_LENGTH} characters or fewer`;
        } else if (!NAME_PATTERN.test(formData.lastName.trim())) {
          errors.lastName = 'Last name can only contain letters, spaces, hyphens, and apostrophes';
        }
      }

      // Bug 16: middleName — optional field but must be valid if provided, max 25 chars
      if (formData.middleName.trim()) {
        if (formData.middleName.trim().length > NAME_MAX_LENGTH) {
          errors.middleName = `Middle name must be ${NAME_MAX_LENGTH} characters or fewer`;
        } else if (!NAME_PATTERN.test(formData.middleName.trim())) {
          errors.middleName = 'Middle name can only contain letters, spaces, hyphens, and apostrophes';
        }
      }

      if (!formData.email.trim()) {
        errors.email = 'Email is required';
      } else if (!EMAIL_PATTERN.test(formData.email) || !isCrmEmail(formData.email)) {
        errors.email = 'Invalid email format';
      }

      if (!formData.gender) errors.gender = 'Please select gender';

      // Bug 20: calendar-accurate DOB validation
      if (!formData.dateOfBirth) {
        errors.dateOfBirth = 'Date of birth is required';
      } else {
        const dobError = validateDOB(formData.dateOfBirth);
        if (dobError) errors.dateOfBirth = dobError;
        else if (!isCrmDateOfBirth(formData.dateOfBirth)) errors.dateOfBirth = 'Enter the date of birth as YYYY-MM-DD';
      }

      if (!formData.maritalStatus) errors.maritalStatus = 'Please select marital status';
      break;
    }

    case 'address': {
      // Bug 17: street character validation + max 150 chars
      if (!formData.address.street.trim()) {
        errors.street = 'Street address is required';
      } else if (formData.address.street.trim().length > STREET_MAX_LENGTH) {
        errors.street = `Street address must be ${STREET_MAX_LENGTH} characters or fewer`;
      } else if (!ADDRESS_PATTERN.test(formData.address.street.trim())) {
        errors.street = 'Street address contains invalid characters';
      }

      // Bug 17: city character validation + max 150 chars
      if (!formData.address.city.trim()) {
        errors.city = 'City is required';
      } else if (formData.address.city.trim().length > CITY_MAX_LENGTH) {
        errors.city = `City name must be ${CITY_MAX_LENGTH} characters or fewer`;
      } else if (!CITY_PATTERN.test(formData.address.city.trim())) {
        errors.city = 'City name can only contain letters, spaces, and hyphens';
      }

      if (!formData.address.state) errors.state = 'State is required';

      // CRM rule: 6 digits, not starting with 0.
      if (!formData.address.pincode || !isCrmPincode(formData.address.pincode)) {
        errors.pincode = 'Valid 6-digit PIN code is required';
      }
      break;
    }

    case 'documents': {
      // Bug 18: PAN format validation (AAAAA0000A)
      if (!formData.panNumber) {
        errors.panNumber = 'PAN number is required';
      } else if (!PAN_PATTERN.test(formData.panNumber)) {
        errors.panNumber = 'PAN must be in the format AAAAA0000A (5 letters, 4 digits, 1 letter)';
      }

      // CRM rule: exactly 12 digits (spaces are removed before sending).
      if (!isCrmAadhaar(formData.aadhaarNumber)) {
        errors.aadhaarNumber = 'Valid 12-digit Aadhaar is required';
      }
      break;
    }

    case 'financial': {
      if (!formData.occupation) errors.occupation = 'Occupation is required';
      if (!formData.employerName.trim()) {
        errors.employerName = 'Employer name is required';
      } else if (formData.employerName.length > EMPLOYER_NAME_MAX_LENGTH) {
        errors.employerName = `Employer name must be ${EMPLOYER_NAME_MAX_LENGTH} characters or fewer`;
      }

      if (
        !formData.monthlyIncome ||
        formData.monthlyIncome < (formData.occupation === 'business' ? 833333 : 35000)
      ) {
        errors.monthlyIncome =
          formData.occupation === 'business'
            ? 'Annual turnover must be at least ₹1,00,00,000 (1 Crore)'
            : 'Monthly salary must be at least ₹35,000';
      } else if (formData.monthlyIncome > MAX_MONTHLY_INCOME) {
        errors.monthlyIncome =
          formData.occupation === 'business'
            ? 'Annual turnover must not exceed ₹60,00,00,000 (60 Crore)'
            : 'Monthly salary must not exceed ₹5,00,00,000 (5 Crore)';
      }

      if (formData.yearsOfExperience < 3) {
        errors.yearsOfExperience = 'Minimum 3 years of experience required';
      }

      // Bugs 11/13: experience cannot exceed age − 18
      // Calendar age: on the birthday itself the person is already a year older.
      const dob = formData.dateOfBirth ? parseLocalDate(formData.dateOfBirth) : null;
      if (dob) {
        const age = calendarAge(dob, new Date());
        const maxExperience = Math.max(0, age - 18);
        if (formData.yearsOfExperience > maxExperience) {
          errors.yearsOfExperience = `Years of experience (${formData.yearsOfExperience}) cannot exceed ${maxExperience} years for someone aged ${age}`;
        }
      }

      if (!formData.cibilScore || formData.cibilScore < 700) {
        errors.cibilScore = 'Minimum required CIBIL score is 700';
      }

      // Bug 14: user must explicitly select yes or no for existing loans
      if (!formData.hasExistingLoans) {
        errors.hasExistingLoans = 'Please indicate whether you have existing loans';
      }

      // UAT fix: outstanding amount per loan must not exceed ₹500 crore
      formData.existingLoans.forEach((loan, i) => {
        if (loan.outstandingAmount > MAX_OUTSTANDING_AMOUNT) {
          errors[`outstandingAmount_${i}`] =
            'Outstanding amount must not exceed ₹5,00,00,00,000 (500 Crore)';
        }
        // CRM rule: every existing loan needs its type.
        if (formData.hasExistingLoans !== 'no' && !loan.loanType?.trim()) {
          errors[`loanType_${i}`] = 'Loan type is required';
        }
      });
      if (formData.existingLoans.length > CRM_LIMITS.existingLoansMax) {
        errors.hasExistingLoans = `At most ${CRM_LIMITS.existingLoansMax} existing loans can be added`;
      }

      // Bug 19: collateral fields for secured loans
      if (formData.loanType === 'secured') {
        if (!formData.collateral?.propertyType) {
          errors.propertyType = 'Property type is required';
        }
        if (!formData.collateral?.estimatedValue || formData.collateral.estimatedValue < 100000) {
          errors.estimatedValue = 'Valid estimated value is required';
        }
        if (!formData.collateral?.ownershipStatus) {
          errors.ownershipStatus = 'Ownership status is required';
        }
        const propertyAddress = formData.collateral?.propertyAddress?.trim() ?? '';
        if (!propertyAddress) {
          errors.propertyAddress = 'Property address is required';
        } else if (propertyAddress.length > COLLATERAL_ADDRESS_MAX_LENGTH) {
          errors.propertyAddress = `Property address must be ${COLLATERAL_ADDRESS_MAX_LENGTH} characters or fewer`;
        } else if (!ADDRESS_PATTERN.test(propertyAddress)) {
          errors.propertyAddress = 'Property address contains invalid characters';
        }
      }
      break;
    }

    case 'loan-details': {
      // Bug 5: enforce minimum loan amounts + spec maximum ₹100 crore
      const minLoanAmount = formData.loanType === 'secured' ? 100000 : 50000;
      const minLoanLabel = formData.loanType === 'secured' ? '₹1,00,000' : '₹50,000';
      if (!formData.loanAmount || formData.loanAmount < minLoanAmount) {
        errors.loanAmount = `Loan amount must be at least ${minLoanLabel}`;
      } else if (formData.loanAmount > MAX_LOAN_AMOUNT) {
        errors.loanAmount = 'Loan amount must not exceed ₹1,00,00,00,000 (100 Crore)';
      }

      if (!formData.loanPurpose) errors.loanPurpose = 'Loan purpose is required';

      // Bug 10: tenure must be explicitly selected
      if (!formData.preferredTenure) errors.preferredTenure = 'Tenure is required';
      else if (!isWholeMonths(formData.preferredTenure)) errors.preferredTenure = 'Tenure must be a whole number of months';

      // Bug 2: interest rate minimum
      if (!formData.interestRate || formData.interestRate < 10.5) {
        errors.interestRate = 'Minimum expected interest rate is 10.5%';
      }
      break;
    }
  }

  return errors;
}
