export interface ExistingLoan {
  loanType: string;
  outstandingAmount: number;
  emi: number;
  tenure: 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
}

export interface Collateral {
  propertyType: 'residential' | 'commercial' | 'land' | 'vehicle' | 'gold' | 'other';
  estimatedValue: number;
  ownershipStatus: 'self-owned' | 'co-owned' | 'parental';
  propertyAddress: string;
}

export interface Address {
  street: string;
  city: string;
  state: string;
  pincode: string;
}

export interface ApplicationFormData {
  phoneNumber: string;
  isPhoneVerified: boolean;
  loanType: 'secured' | 'unsecured' | '';

  // Personal Details
  firstName: string;
  middleName: string;
  lastName: string;
  gender: 'male' | 'female' | 'other' | '';
  dateOfBirth: string;
  maritalStatus: 'single' | 'married' | 'divorced' | 'widowed' | '';
  email: string;

  // Address
  address: Address;

  // Documents
  panNumber: string;
  aadhaarNumber: string;

  // Financial Details
  occupation: 'salaried' | 'self-employed' | 'business' | 'retired' | '';
  employerName: string;
  monthlyIncome: number;
  yearsOfExperience: number;
  // Business applicants only; typed on the financial step (verification is still simulated).
  gstinNumber?: string;

  // Loan History
  hasExistingLoans: 'yes' | 'no' | '';   // explicit user selection — '' means unselected
  existingLoans: ExistingLoan[];

  // Collateral Details (for secured loans)
  collateral?: Collateral;

  // Loan Request
  loanAmount: number;
  loanPurpose: string;
  preferredTenure: number;
  interestRate: number;

  // Calculated Fields
  expectedEMI: number;
  cibilScore: number;
}

export interface Application extends ApplicationFormData {
  _id: string;
  eligibilityScore: number;
  eligibilityStatus: 'pending' | 'likely_approved' | 'likely_rejected';
  status: 'pending' | 'approved' | 'rejected';
  adminNotes: string;
  createdAt: string;
  updatedAt: string;

  // CRM sync (server-owned)
  crmLeadId?: string | null;
  crmSyncStatus?: 'pending' | 'sent' | 'failed';
  crmSyncAttempts?: number;
  crmLastError?: string;
  crmSyncedAt?: string | null;
  crmRetryable?: boolean;
  crmValidationErrors?: Record<string, string[]> | null;
  crmNextAttemptAt?: string | null;
}

export interface EligibilityResult {
  score: number;
  status: 'likely_approved' | 'likely_rejected';
  reasons: string[];
  recommendations: string[];
}

export interface EMICalculation {
  emi: number;
  totalPayment: number;
  totalInterest: number;
  frequency: 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
}

export type FormStep =
  | 'phone'
  | 'loan-type'
  | 'personal'
  | 'address'
  | 'documents'
  | 'financial'
  | 'loan-details'
  | 'review';
