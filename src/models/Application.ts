import mongoose, { Schema, Document } from 'mongoose';

export interface IExistingLoan {
  loanType: string;
  outstandingAmount: number;
  emi: number;
  tenure: 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
}

export type CrmSyncStatus = 'pending' | 'sent' | 'failed';

/**
 * One uploaded applicant document (src/lib/documentStore.ts holds the bytes in
 * GridFS; src/lib/crmDocumentSync.ts sends it to the CRM). Its CRM sync state
 * is its own: a document that fails never marks the lead push as failed.
 */
export interface IApplicationDocument {
  _id: mongoose.Types.ObjectId;
  kind: 'pan' | 'aadhaar' | 'bank_statement' | 'salary_slip';
  /** LOS's id for this file at the CRM: its idempotency key there. */
  clientDocumentId: string;
  /** The GridFS file; it stays set after the file is deleted (see fileDeletedAt). */
  fileId: mongoose.Types.ObjectId;
  /** `<kind><ext>`, never the applicant's own file name. */
  filename: string;
  contentType: 'application/pdf' | 'image/jpeg' | 'image/png';
  size: number;
  sha256: string;
  crmSyncStatus: CrmSyncStatus;
  crmSyncAttempts: number;
  crmLastError: string;
  crmRetryable: boolean;
  crmNextAttemptAt: Date | null;
  crmSyncLockedUntil: Date | null;
  crmDocumentId: string | null;
  crmSyncedAt: Date | null;
  /** When LOS deleted its copy, after the CRM confirmed it. */
  fileDeletedAt: Date | null;
}

export interface ICollateral {
  propertyType: 'residential' | 'commercial' | 'land' | 'vehicle' | 'gold' | 'other';
  estimatedValue: number;
  ownershipStatus: 'self-owned' | 'co-owned' | 'parental';
  propertyAddress: string;
}

export interface IAddress {
  street: string;
  city: string;
  state: string;
  pincode: string;
}

export interface IApplication extends Document {
  /** Multi-org (P5): the org whose apply link this came through (Console org uuid). Set by the server. */
  orgUid: string;
  phoneNumber: string;
  /** No longer set: the mobile OTP was removed (only old applications have it). */
  isPhoneVerified: boolean;
  /** Set only by the server, from a valid verified-email token (lib/otpCrypto.ts). */
  isEmailVerified: boolean;
  emailVerifiedAt?: Date;
  loanType: 'secured' | 'unsecured';

  // Personal Details
  firstName: string;
  middleName: string;
  lastName: string;
  gender: 'male' | 'female' | 'other';
  dateOfBirth: Date;
  maritalStatus: 'single' | 'married' | 'divorced' | 'widowed';
  email: string;

  // Address
  address: IAddress;

  // Documents
  panNumber: string;
  aadhaarNumber: string;

  // Financial Details
  occupation: 'salaried' | 'self-employed' | 'business' | 'retired';
  employerName: string;
  monthlyIncome: number;
  yearsOfExperience: number;
  gstinNumber: string;

  // Loan History
  hasExistingLoans: 'yes' | 'no' | '';
  existingLoans: IExistingLoan[];

  // Collateral Details (for secured loans)
  collateral?: ICollateral;

  // Loan Request
  loanAmount: number;
  loanPurpose: string;
  preferredTenure: number;
  interestRate: number;

  // Calculated Fields
  expectedEMI: number;
  cibilScore: number;
  eligibilityScore: number;
  eligibilityStatus: 'pending' | 'likely_approved' | 'likely_rejected';

  // Admin Fields
  status: 'pending' | 'approved' | 'rejected';
  adminNotes: string;

  // One id per filled-in form, made by the browser when the wizard starts
  // (app/apply/page.tsx). The same key sent again returns this application
  // instead of creating a second one. Absent on older applications.
  submissionKey?: string;

  // CRM sync (src/lib/crmSync.ts)
  crmLeadId: string | null;
  crmSyncStatus: CrmSyncStatus;
  crmSyncAttempts: number;
  crmLastError: string;
  crmSyncedAt: Date | null;
  crmRetryable: boolean;
  crmValidationErrors: Record<string, string[]> | null;
  crmNextAttemptAt: Date | null;
  crmSyncLockedUntil: Date | null;

  // Uploaded documents, each with its own CRM sync state
  documents: IApplicationDocument[];

  createdAt: Date;
  updatedAt: Date;
}

const ApplicationDocumentSchema = new Schema<IApplicationDocument>({
  kind: { type: String, enum: ['pan', 'aadhaar', 'bank_statement', 'salary_slip'], required: true },
  clientDocumentId: { type: String, required: true },
  fileId: { type: Schema.Types.ObjectId, required: true },
  filename: { type: String, required: true },
  contentType: { type: String, enum: ['application/pdf', 'image/jpeg', 'image/png'], required: true },
  size: { type: Number, required: true, min: 1 },
  sha256: { type: String, required: true },
  crmSyncStatus: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
  crmSyncAttempts: { type: Number, default: 0 },
  // Status code / reason only, never applicant data.
  crmLastError: { type: String, default: '' },
  // false when retrying can't help (the CRM refused this file, or it is verified there already).
  crmRetryable: { type: Boolean, default: true },
  crmNextAttemptAt: { type: Date, default: null },
  crmSyncLockedUntil: { type: Date, default: null },
  crmDocumentId: { type: String, default: null },
  crmSyncedAt: { type: Date, default: null },
  fileDeletedAt: { type: Date, default: null },
});

const ExistingLoanSchema = new Schema<IExistingLoan>({
  loanType: { type: String, required: true },
  outstandingAmount: { type: Number, required: true, min: 0, max: 5_00_00_00_000 },
  emi: { type: Number, required: true, min: 0 },
  // How often the EMI is paid. The form always sets it; strict mode used to drop it silently.
  tenure: {
    type: String,
    enum: ['monthly', 'quarterly', 'half-yearly', 'yearly'],
    default: 'monthly',
  },
});

const CollateralSchema = new Schema<ICollateral>({
  propertyType: {
    type: String,
    enum: ['residential', 'commercial', 'land', 'vehicle', 'gold', 'other'],
    required: true,
  },
  estimatedValue: { type: Number, required: true, min: 0 },
  ownershipStatus: {
    type: String,
    enum: ['self-owned', 'co-owned', 'parental'],
    required: true,
  },
  propertyAddress: { type: String, required: true, maxlength: 150 },
});

const AddressSchema = new Schema<IAddress>({
  street: { type: String, required: true, maxlength: 150 },
  city: { type: String, required: true, maxlength: 150 },
  state: { type: String, required: true },
  pincode: { type: String, required: true },
});

const ApplicationSchema = new Schema<IApplication>(
  {
    orgUid: { type: String, required: true, index: true },
    phoneNumber: { type: String, required: true },
    isPhoneVerified: { type: Boolean, default: false },
    isEmailVerified: { type: Boolean, default: false },
    emailVerifiedAt: { type: Date },
    loanType: {
      type: String,
      enum: ['secured', 'unsecured'],
      required: true,
    },

    // Personal Details
    firstName: { type: String, required: true, maxlength: 25 },
    middleName: { type: String, default: '', maxlength: 25 },
    lastName: { type: String, default: '', maxlength: 25 },
    gender: {
      type: String,
      enum: ['male', 'female', 'other'],
      required: true,
    },
    dateOfBirth: { type: Date, required: true },
    maritalStatus: {
      type: String,
      enum: ['single', 'married', 'divorced', 'widowed'],
      required: true,
    },
    email: {
      type: String,
      required: true,
      match: [/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/, 'Invalid email format'],
    },

    // Address
    address: { type: AddressSchema, required: true },

    // Documents
    panNumber: { type: String, required: true },
    aadhaarNumber: { type: String, required: true },

    // Financial Details
    occupation: {
      type: String,
      enum: ['salaried', 'self-employed', 'business', 'retired'],
      required: true,
    },
    employerName: { type: String, required: true, maxlength: 50 },
    monthlyIncome: { type: Number, required: true, max: 5_00_00_000 },
    yearsOfExperience: { type: Number, required: true },
    // Business applicants only. The financial step's GSTIN check is still a
    // simulation (FinancialDetails.tsx), so this is the number as typed: unverified.
    gstinNumber: { type: String, default: '', uppercase: true, trim: true, maxlength: 15 },

    // Loan History
    hasExistingLoans: { type: String, enum: ['yes', 'no', ''], default: '' },
    existingLoans: { type: [ExistingLoanSchema], default: [] },

    // Collateral Details
    collateral: { type: CollateralSchema },

    // Loan Request
    loanAmount: { type: Number, required: true, max: 1_00_00_00_000 },
    loanPurpose: { type: String, required: true },
    preferredTenure: { type: Number, required: true },
    interestRate: { type: Number, default: 12 },

    // Calculated Fields
    expectedEMI: { type: Number, default: 0 },
    // Self-declared on the financial step (the form requires 700+). Strict mode used to drop it.
    cibilScore: { type: Number, min: 0, max: 900 },
    eligibilityScore: { type: Number, default: 0 },
    eligibilityStatus: {
      type: String,
      enum: ['pending', 'likely_approved', 'likely_rejected'],
      default: 'pending',
    },

    // Admin Fields
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    adminNotes: { type: String, default: '' },

    // The browser's id for this filled-in form (see IApplication). Unique
    // when present (index below).
    submissionKey: { type: String, default: undefined },

    // CRM sync: every application is pushed to the Lender CRM intake
    // (src/lib/crmSync.ts). Only the server sets these, never the request body.
    crmLeadId: { type: String, default: null },
    crmSyncStatus: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending', index: true },
    crmSyncAttempts: { type: Number, default: 0 },
    // Status code / reason only, never applicant data.
    crmLastError: { type: String, default: '' },
    crmSyncedAt: { type: Date, default: null },
    // false after a CRM validation error (400/422): the cron stops retrying it.
    crmRetryable: { type: Boolean, default: true },
    // The CRM's field errors ({ field: [message] }), shown to the admin.
    crmValidationErrors: { type: Schema.Types.Mixed, default: null },
    crmNextAttemptAt: { type: Date, default: null },
    // A short lease so two pushes of the same application never run at once.
    crmSyncLockedUntil: { type: Date, default: null },

    // Uploaded documents (src/lib/crmDocumentSync.ts). Server-set only.
    documents: { type: [ApplicationDocumentSchema], default: [] },
  },
  {
    timestamps: true,
  }
);

// The cron's document query: sent leads with a document still to send.
ApplicationSchema.index({ crmSyncStatus: 1, 'documents.crmSyncStatus': 1 });

// A double submit of one form can never store two applications. Partial, so
// the applications saved before submissionKey existed (none set) are fine.
ApplicationSchema.index(
  { submissionKey: 1 },
  { unique: true, partialFilterExpression: { submissionKey: { $type: 'string' } } }
);

export default mongoose.models.Application ||
  mongoose.model<IApplication>('Application', ApplicationSchema);
