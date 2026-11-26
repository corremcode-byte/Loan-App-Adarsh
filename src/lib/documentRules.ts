/**
 * The applicant documents LOS collects, and the rules a file must pass. Used by
 * the form (in the browser) and by POST /api/applications (on the server), so
 * both apply exactly the same rules. No Node-only imports here.
 *
 * Every rule mirrors the Lender CRM, which receives these files
 * (crm-lender/CRM-lender/docs/EXTERNAL_INTAKE.md section 10):
 *   - kinds and the CRM checklist type each one fills: the CRM's
 *     KIND_TO_DOCUMENT_TYPE (controllers/externalIntakeDocumentController.js)
 *   - which are required: the CRM's mandatory list for the checklist an LOS
 *     lead gets (loan type business_loan, client type individual,
 *     migrations 005 + 028)
 *   - file checks: the CRM upload middleware (middleware/singleFileUpload.js):
 *     real PDF / JPG / PNG bytes, matching the name and type, at most 5 MB
 * src/__tests__/documentRulesParity.test.ts checks these against the CRM's code.
 */

export const DOCUMENT_KINDS = ['pan', 'aadhaar', 'bank_statement', 'salary_slip'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  pan: 'PAN card',
  aadhaar: 'Aadhaar card',
  bank_statement: 'Bank statement',
  salary_slip: 'Salary slip',
};

/** LOS kind -> the CRM checklist document it fills. */
export const CRM_DOCUMENT_TYPE_BY_KIND: Record<DocumentKind, string> = {
  pan: 'pan_individual',
  aadhaar: 'aadhaar',
  bank_statement: 'bank_statement',
  salary_slip: 'salary_slip',
};

/**
 * The CRM checklist every LOS lead gets, whatever its LOS loan type (secured or
 * unsecured): CRM loan type business_loan, client type individual. Its
 * mandatory documents, as configured in the CRM today. transunion_cibil is
 * the credit bureau report the lender pulls itself: LOS can't collect it.
 */
export const CRM_CHECKLIST_FOR_LOS = {
  loanType: 'business_loan',
  clientType: 'individual',
  mandatory: ['bank_statement', 'transunion_cibil', 'aadhaar', 'pan_individual'],
} as const;

/** CRM mandatory documents LOS has no way to collect. */
export const CRM_MANDATORY_NOT_COLLECTED: readonly string[] = CRM_CHECKLIST_FOR_LOS.mandatory.filter(
  (t) => !Object.values(CRM_DOCUMENT_TYPE_BY_KIND).includes(t)
);

/** The CRM checklist per LOS loan type. Both share one today; kept per type so a split is one line. */
export const CRM_CHECKLIST_BY_LOS_LOAN_TYPE: Record<'secured' | 'unsecured', typeof CRM_CHECKLIST_FOR_LOS> = {
  secured: CRM_CHECKLIST_FOR_LOS,
  unsecured: CRM_CHECKLIST_FOR_LOS,
};

/** The documents this applicant must upload: every kind whose CRM document is mandatory for their loan type. */
export function requiredDocumentKinds(app: { loanType?: string; occupation?: string }): DocumentKind[] {
  const checklist = CRM_CHECKLIST_BY_LOS_LOAN_TYPE[app.loanType as 'secured' | 'unsecured'] ?? CRM_CHECKLIST_FOR_LOS;
  return DOCUMENT_KINDS.filter((k) => (checklist.mandatory as readonly string[]).includes(CRM_DOCUMENT_TYPE_BY_KIND[k]));
}

/** The documents this applicant may upload: the salary slip only when salaried. */
export function allowedDocumentKinds(app: { loanType?: string; occupation?: string }): DocumentKind[] {
  return DOCUMENT_KINDS.filter((k) => k !== 'salary_slip' || app.occupation === 'salaried');
}

export const MAX_DOCUMENT_MB = 5;
export const MAX_DOCUMENT_BYTES = MAX_DOCUMENT_MB * 1024 * 1024;
/** For <input accept>. */
export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

type RealType = 'application/pdf' | 'image/jpeg' | 'image/png';
const SIGNATURES: Array<{ mime: RealType; extensions: string[]; magic: number[] }> = [
  { mime: 'application/pdf', extensions: ['.pdf'], magic: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { mime: 'image/jpeg', extensions: ['.jpg', '.jpeg'], magic: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', extensions: ['.png'], magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];
/** How many leading bytes detectDocumentType needs. */
export const SIGNATURE_BYTES = 8;

/** The real type of a file from its first bytes, or null when it is none of PDF / JPG / PNG. */
export function detectDocumentType(head: Uint8Array): RealType | null {
  const match = SIGNATURES.find((s) => head.length >= s.magic.length && s.magic.every((b, i) => head[i] === b));
  return match ? match.mime : null;
}

const extensionOf = (name: string) => {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
};

/** The extension to store and send a file under: the one matching its real type. */
export function extensionForType(type: RealType): string {
  return type === 'application/pdf' ? '.pdf' : type === 'image/png' ? '.png' : '.jpg';
}

/**
 * null when the file is acceptable, else a message for the applicant.
 * `head` is the file's first SIGNATURE_BYTES (or more) bytes.
 */
export function checkDocumentFile(file: { name: string; type: string; size: number; head: Uint8Array }): string | null {
  if (!file.size) return 'The file is empty.';
  if (file.size > MAX_DOCUMENT_BYTES) return `The file is too large: the maximum is ${MAX_DOCUMENT_MB} MB.`;
  const real = detectDocumentType(file.head);
  if (!real) return 'Only PDF, JPG or PNG files are accepted.';
  const sig = SIGNATURES.find((s) => s.mime === real)!;
  // Same rule as the CRM: the name and the type must say the same format as the content.
  if (file.type !== real || !sig.extensions.includes(extensionOf(file.name))) {
    return 'The file does not match its name or type. Upload the original PDF, JPG or PNG.';
  }
  return null;
}

/** Per-kind errors for a set of chosen files, keyed `document_<kind>`. */
export function checkDocumentSet(
  app: { loanType?: string; occupation?: string },
  chosen: Partial<Record<DocumentKind, unknown>>
): Record<string, string> {
  const errors: Record<string, string> = {};
  const allowed = allowedDocumentKinds(app);
  for (const kind of requiredDocumentKinds(app)) {
    if (!chosen[kind]) errors[`document_${kind}`] = `${DOCUMENT_LABELS[kind]} is required`;
  }
  for (const kind of Object.keys(chosen) as DocumentKind[]) {
    if (chosen[kind] && !allowed.includes(kind)) {
      errors[`document_${kind}`] = (DOCUMENT_KINDS as readonly string[]).includes(kind)
        ? `${DOCUMENT_LABELS[kind]} is only for salaried applicants`
        : 'Unknown document';
    }
  }
  return errors;
}
