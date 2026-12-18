/**
 * Sends an LOS application to the Lender CRM intake
 * (crm-lender/CRM-lender/docs/EXTERNAL_INTAKE.md, contract v4), and its documents.
 *
 * Mapping notes:
 *   - The CRM names differ from the LMS ones in three places: `pan`, `aadhaar`
 *     and `expectedLoanAmount` (not panNumber / aadhaarNumber / loanAmount).
 *   - externalId is the LOS application _id: the CRM's idempotency key, so a
 *     repeat send returns the same lead (200, alreadyExisted: true).
 *   - Optional values the applicant didn't give are left out, never sent empty.
 *   - The LOS eligibility check goes in losEligibilityScore / losEligibilityStatus /
 *     losExpectedEmi (real CRM fields since contract v3), not in notes.
 *
 * Config (env): CRM_INTAKE_URL (full URL of /leads/external-intake),
 * CRM_INTAKE_API_KEY, and optionally CRM_INTAKE_HMAC_SECRET to sign requests.
 */
import crypto from 'crypto';

export const CRM_TIMEOUT_MS = 10_000;

/** What crmClient reads from an application (a lean Mongo document or the form data). */
export interface LosApplicationForCrm {
  _id: unknown;
  /** Multi-org (P6): the Console uuid of the org the application belongs to. The CRM files the lead in that org. */
  orgUid?: string;
  phoneNumber: string;
  loanType: string;
  firstName: string;
  middleName?: string;
  lastName?: string;
  gender: string;
  dateOfBirth: Date | string;
  maritalStatus: string;
  email: string;
  address: { street: string; city: string; state: string; pincode: string };
  panNumber: string;
  aadhaarNumber: string;
  occupation: string;
  employerName?: string;
  monthlyIncome: number;
  yearsOfExperience?: number;
  gstinNumber?: string;
  hasExistingLoans?: string;
  existingLoans?: Array<{ loanType: string; outstandingAmount: number; emi: number; tenure?: string }>;
  collateral?: { propertyType: string; estimatedValue: number; ownershipStatus: string; propertyAddress: string } | null;
  loanAmount: number;
  loanPurpose: string;
  preferredTenure: number;
  interestRate?: number;
  cibilScore?: number;
  expectedEMI?: number;
  eligibilityScore?: number;
  eligibilityStatus?: string;
}

export type CrmIntakePayload = Record<string, unknown>;

const present = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');
const text = (v: unknown) => (present(v) ? String(v).trim() : undefined);

/** A calendar day as YYYY-MM-DD. Mongo stores the form's 'YYYY-MM-DD' as UTC midnight, so read it in UTC. */
export function toIsoDay(value: Date | string): string | undefined {
  if (!present(value)) return undefined;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
}

/** The CRM intake body for one LOS application, exactly as EXTERNAL_INTAKE.md describes. */
export function mapApplicationToCrmIntake(app: LosApplicationForCrm): CrmIntakePayload {
  const name = [app.firstName, app.middleName, app.lastName].map(text).filter(Boolean).join(' ');
  const secured = app.loanType === 'secured';
  const loans = app.hasExistingLoans === 'no' ? [] : (app.existingLoans || []);
  const cibil = Number(app.cibilScore);

  const score = Number(app.eligibilityScore);
  const ELIGIBILITY_STATUSES = ['likely_approved', 'likely_rejected', 'pending'];

  const payload: CrmIntakePayload = {
    externalId: String(app._id),
    // P6: the org, part of the signed body. The CRM refuses an intake without it (422 ORG_REQUIRED).
    orgUid: text(app.orgUid)?.toLowerCase(),
    contactName: name,
    phone: text(app.phoneNumber),
    email: text(app.email),
    pan: text(app.panNumber)?.toUpperCase(),
    aadhaar: text(app.aadhaarNumber)?.replace(/\s/g, ''),
    expectedLoanAmount: Number(app.loanAmount),
    // The CRM accepts 300-900. LOS stores 0 when the applicant gave none.
    cibilScore: Number.isFinite(cibil) && cibil >= 300 && cibil <= 900 ? cibil : undefined,
    loanType: text(app.loanType),
    firstName: text(app.firstName),
    middleName: text(app.middleName),
    lastName: text(app.lastName),
    gender: text(app.gender),
    dateOfBirth: toIsoDay(app.dateOfBirth),
    maritalStatus: text(app.maritalStatus),
    address: app.address
      ? { street: text(app.address.street), city: text(app.address.city), state: text(app.address.state), pincode: text(app.address.pincode) }
      : undefined,
    occupation: text(app.occupation),
    employerName: text(app.employerName),
    monthlyIncome: present(app.monthlyIncome) ? Number(app.monthlyIncome) : undefined,
    yearsOfExperience: present(app.yearsOfExperience) ? Number(app.yearsOfExperience) : undefined,
    loanPurpose: text(app.loanPurpose),
    // Whole months (the CRM column is an INTEGER).
    preferredTenure: present(app.preferredTenure) ? Math.round(Number(app.preferredTenure)) : undefined,
    interestRate: present(app.interestRate) ? Number(app.interestRate) : undefined,
    existingLoans: loans.length
      ? loans.map((l) => ({ loanType: l.loanType, outstandingAmount: Number(l.outstandingAmount), emi: Number(l.emi), ...(l.tenure ? { tenure: l.tenure } : {}) }))
      : undefined,
    // Collateral only means something on a secured loan (LMS ignores it otherwise).
    collateral: secured && app.collateral && present(app.collateral.propertyType)
      ? {
        propertyType: app.collateral.propertyType,
        estimatedValue: Number(app.collateral.estimatedValue),
        ownershipStatus: app.collateral.ownershipStatus,
        propertyAddress: text(app.collateral.propertyAddress),
      }
      : undefined,
    // A business applicant's GSTIN, as typed (the LOS check is still simulated).
    businessIdentifier: app.occupation === 'business' ? text(app.gstinNumber)?.toUpperCase() : undefined,
    // LOS's own eligibility check, as the CRM's real fields (EXTERNAL_INTAKE.md v3, section 4.2a).
    losEligibilityScore: present(app.eligibilityScore) && Number.isFinite(score) && score >= 0 && score <= 100 ? score : undefined,
    losEligibilityStatus: ELIGIBILITY_STATUSES.includes(String(app.eligibilityStatus)) ? String(app.eligibilityStatus) : undefined,
    losExpectedEmi: Number(app.expectedEMI) > 0 ? Math.round(Number(app.expectedEMI) * 100) / 100 : undefined,
  };

  // Drop what wasn't given, so nothing is sent as null or "".
  return Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined));
}

export interface CrmConfig {
  url: string;
  apiKey: string;
  hmacSecret?: string;
  /** Suite mode: the per-org app-to-app headers (lib/suite/crmLink.ts: Authorization: Suite <token>, x-suite-org). */
  extraHeaders?: Record<string, string>;
}

export function getCrmConfig(env: NodeJS.ProcessEnv = process.env): CrmConfig | null {
  const url = (env.CRM_INTAKE_URL || '').trim();
  const apiKey = (env.CRM_INTAKE_API_KEY || '').trim();
  if (!url || !apiKey) return null;
  return { url, apiKey, hmacSecret: (env.CRM_INTAKE_HMAC_SECRET || '').trim() || undefined };
}

/** x-signature = hex HMAC-SHA256(secret, `${timestamp}.${body}`), over the exact string sent. */
export function signBody(secret: string, timestamp: string, body: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export type CrmPushResult =
  | { ok: true; leadId: string; alreadyExisted: boolean; autoRejected: boolean }
  | {
    ok: false;
    retryable: boolean;
    status?: number;
    /** Short, safe for logs and the admin screen: status / reason / field names only. */
    error: string;
    fieldErrors?: Record<string, string[]>;
    retryAfterSeconds?: number;
  };

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Error text is stored on the application and shown to admins, so it must never
 * carry applicant data. The CRM's messages don't echo values today; this keeps
 * that true even if one ever did (emails, phone/Aadhaar-length digit runs, PANs).
 */
export function scrubPersonalData(message: string): string {
  return message
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[pan]')
    .replace(/\d[\d\s-]{8,}\d/g, '[number]');
}

/**
 * One push. Never throws: every outcome is a CrmPushResult.
 *   2xx                -> ok (200 with alreadyExisted: true is a success too)
 *   400 / 422          -> validation failure, NOT retryable (the same data fails again)
 *   401 / 403          -> key or signature problem: retryable once the config is fixed
 *   429 / 5xx / network / timeout -> retryable
 */
export async function pushToCrm(
  payload: CrmIntakePayload,
  config: CrmConfig,
  { fetchImpl = fetch as FetchLike, now = () => Date.now(), timeoutMs = CRM_TIMEOUT_MS }: { fetchImpl?: FetchLike; now?: () => number; timeoutMs?: number } = {}
): Promise<CrmPushResult> {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { ...config.extraHeaders, 'Content-Type': 'application/json', 'x-api-key': config.apiKey };
  if (config.hmacSecret) {
    const ts = String(Math.floor(now() / 1000));
    headers['x-timestamp'] = ts;
    headers['x-signature'] = signBody(config.hmacSecret, ts, body);
  }

  let res: Response;
  try {
    res = await fetchImpl(config.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    // fetch wraps the socket error: in cause.code, or (several addresses tried) in cause.errors[].code.
    const e = err as { name?: string; code?: string; cause?: { code?: string; errors?: Array<{ code?: string }> } };
    const reason = e?.name === 'TimeoutError' || e?.name === 'AbortError'
      ? `timeout after ${timeoutMs / 1000}s`
      : (e?.cause?.code || e?.cause?.errors?.find((x) => x?.code)?.code || e?.code || (e?.cause as { message?: string })?.message || 'network error');
    return { ok: false, retryable: true, error: `CRM unreachable (${reason})` };
  }

  let json: Record<string, unknown> | null = null;
  try { json = (await res.json()) as Record<string, unknown>; } catch { json = null; }

  if (res.ok) {
    const lead = (json?.lead || {}) as { id?: unknown };
    if (!lead.id) return { ok: false, retryable: true, status: res.status, error: `CRM answered ${res.status} without a lead id` };
    return { ok: true, leadId: String(lead.id), alreadyExisted: json?.alreadyExisted === true, autoRejected: json?.autoRejected === true };
  }

  const crmError = typeof json?.error === 'string' ? scrubPersonalData(json.error.slice(0, 300)) : '';
  if (res.status === 400 || res.status === 422) {
    const raw = json?.errors && typeof json.errors === 'object' ? (json.errors as Record<string, unknown>) : null;
    const fieldErrors = raw
      ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, (Array.isArray(v) ? v : [v]).map((m) => scrubPersonalData(String(m)))]))
      : { _: [crmError || 'Rejected by the CRM'] };
    return { ok: false, retryable: false, status: res.status, error: `CRM rejected the application (HTTP ${res.status}): ${crmError || 'validation failed'}`, fieldErrors };
  }
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after')) || undefined;
    return { ok: false, retryable: true, status: 429, error: 'CRM rate limit (HTTP 429)', retryAfterSeconds: retryAfter };
  }
  if (res.status === 401 || res.status === 403) {
    const reason = typeof json?.reason === 'string' ? ` (${json.reason})` : '';
    return { ok: false, retryable: true, status: res.status, error: `CRM refused the API key or signature (HTTP ${res.status})${reason}` };
  }
  return { ok: false, retryable: true, status: res.status, error: `CRM error (HTTP ${res.status})` };
}

// ── Documents (EXTERNAL_INTAKE.md section 10, contract v4) ───────────────────

/** POST <CRM_INTAKE_URL>/<externalId>/documents */
export function crmDocumentsUrl(intakeUrl: string, externalId: string): string {
  return `${intakeUrl.replace(/\/+$/, '')}/${encodeURIComponent(externalId)}/documents`;
}

/** What a documents upload signs: `${ts}.${externalId}.${kind}.${clientDocumentId}.${sha256 of the file}.${orgUid}` (P6: the org is signed too). */
export function signDocument(
  secret: string,
  timestamp: string,
  doc: { externalId: string; kind: string; clientDocumentId: string; sha256: string; orgUid: string }
): string {
  return crypto.createHmac('sha256', secret)
    .update(`${timestamp}.${doc.externalId}.${doc.kind}.${doc.clientDocumentId}.${doc.sha256}.${doc.orgUid}`)
    .digest('hex');
}

export interface CrmDocumentUpload {
  /** The LOS application id: the externalId the lead was created with. */
  externalId: string;
  /** P6: the application's org (sent and signed). */
  orgUid: string;
  kind: string;
  clientDocumentId: string;
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

export type CrmDocumentPushResult =
  | { ok: true; documentId: string; alreadyReceived: boolean }
  | { ok: false; retryable: boolean; status?: number; error: string; retryAfterSeconds?: number };

/**
 * One document upload. Never throws.
 *   200 / 201            -> ok (200 = the CRM already had this clientDocumentId)
 *   409                  -> verified (or under review) in the CRM already: NOT retryable
 *   400 / 413 / 422      -> the CRM refused this file: NOT retryable
 *   404                  -> the CRM has no lead for this application (yet): retryable
 *   401 / 403            -> key or signature problem: retryable once the config is fixed
 *   429 / 5xx / network / timeout -> retryable
 */
export async function pushDocumentToCrm(
  doc: CrmDocumentUpload,
  config: CrmConfig,
  { fetchImpl = fetch as FetchLike, now = () => Date.now(), timeoutMs = 30_000 }: { fetchImpl?: FetchLike; now?: () => number; timeoutMs?: number } = {}
): Promise<CrmDocumentPushResult> {
  const sha256 = crypto.createHash('sha256').update(doc.bytes).digest('hex');
  const headers: Record<string, string> = { ...config.extraHeaders, 'x-api-key': config.apiKey };
  if (config.hmacSecret) {
    const ts = String(Math.floor(now() / 1000));
    headers['x-timestamp'] = ts;
    headers['x-signature'] = signDocument(config.hmacSecret, ts, { ...doc, sha256 });
  }
  const form = new FormData();
  form.append('kind', doc.kind);
  form.append('clientDocumentId', doc.clientDocumentId);
  form.append('orgUid', doc.orgUid); // before the file, so the CRM has it when the file arrives
  form.append('file', new Blob([Buffer.from(doc.bytes)], { type: doc.contentType }), doc.filename);

  let res: Response;
  try {
    res = await fetchImpl(crmDocumentsUrl(config.url, doc.externalId), { method: 'POST', headers, body: form, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const e = err as { name?: string; code?: string; cause?: { code?: string; errors?: Array<{ code?: string }> } };
    const reason = e?.name === 'TimeoutError' || e?.name === 'AbortError'
      ? `timeout after ${timeoutMs / 1000}s`
      : (e?.cause?.code || e?.cause?.errors?.find((x) => x?.code)?.code || e?.code || 'network error');
    return { ok: false, retryable: true, error: `CRM unreachable (${reason})` };
  }

  let json: Record<string, unknown> | null = null;
  try { json = (await res.json()) as Record<string, unknown>; } catch { json = null; }

  if (res.ok) {
    const d = (json?.document || {}) as { id?: unknown };
    if (!d.id) return { ok: false, retryable: true, status: res.status, error: `CRM answered ${res.status} without a document id` };
    return { ok: true, documentId: String(d.id), alreadyReceived: json?.alreadyReceived === true };
  }

  const crmError = typeof json?.error === 'string' ? scrubPersonalData(json.error.slice(0, 300)) : '';
  const code = typeof json?.code === 'string' ? ` [${json.code}]` : '';
  if (res.status === 409) {
    return { ok: false, retryable: false, status: 409, error: `CRM already has this document verified or under review (HTTP 409)${code}` };
  }
  if (res.status === 400 || res.status === 413 || res.status === 422) {
    return { ok: false, retryable: false, status: res.status, error: `CRM refused the document (HTTP ${res.status})${code}: ${crmError || 'rejected'}` };
  }
  if (res.status === 404) {
    return { ok: false, retryable: true, status: 404, error: 'CRM has no lead for this application yet (HTTP 404)' };
  }
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after')) || undefined;
    return { ok: false, retryable: true, status: 429, error: 'CRM rate limit (HTTP 429)', retryAfterSeconds: retryAfter };
  }
  if (res.status === 401 || res.status === 403) {
    const reason = typeof json?.reason === 'string' ? ` (${json.reason})` : '';
    return { ok: false, retryable: true, status: res.status, error: `CRM refused the API key or signature (HTTP ${res.status})${reason}` };
  }
  return { ok: false, retryable: true, status: res.status, error: `CRM error (HTTP ${res.status})` };
}
