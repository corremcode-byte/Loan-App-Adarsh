import { NextResponse } from 'next/server';
import { formatINR } from '@/lib/money';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { stripServerOwnedFields } from '@/lib/serverOwnedFields';
import { calculateEligibility } from '@/lib/eligibility';
import { getCrmConfig } from '@/lib/crmClient';
import { syncApplication } from '@/lib/crmSync';
import { runAfterResponse } from '@/lib/afterResponse';
import { calculateEMI } from '@/lib/emi';
import { validateDOB } from '@/lib/dobValidation';
import { validateForCrm } from '@/lib/crmRules';
import { parseApplicationRequest, type UploadedDocument } from '@/lib/applicationRequest';
import { checkDocumentSet, checkDocumentFile, detectDocumentType, extensionForType, type DocumentKind } from '@/lib/documentRules';
import { saveDocument, deleteDocument } from '@/lib/documentStore';
import { syncApplicationDocuments } from '@/lib/crmDocumentSync';
import type { IApplication, IApplicationDocument } from '@/models/Application';
import { isValidSubmissionKey, isDuplicateSubmissionKeyError } from '@/lib/submissionKey';
import { normalizeEmail, verifyEmailToken } from '@/lib/otpCrypto';
import { resolveApplyOrg, storageRefusal } from '@/lib/orgs';

/** Per-kind problems with the uploaded files, keyed `document_<kind>` like the form's errors. */
function checkUploadedDocuments(data: { loanType?: string; occupation?: string }, files: Partial<Record<DocumentKind, UploadedDocument>>) {
  const errors = checkDocumentSet(data, files);
  for (const [kind, file] of Object.entries(files) as Array<[DocumentKind, UploadedDocument]>) {
    if (errors[`document_${kind}`]) continue;
    const problem = checkDocumentFile({ name: file.name, type: file.type, size: file.size, head: file.bytes.subarray(0, 16) });
    if (problem) errors[`document_${kind}`] = problem;
  }
  return errors;
}

/**
 * The answer when this form (its submissionKey) was already submitted: the
 * stored application, as a success, with nothing stored or pushed again.
 * Only for the same phone number, and only ids and the eligibility outcome:
 * the key alone never reveals an application's details.
 */
function alreadySubmittedResponse(existing: IApplication, phoneNumber: unknown) {
  if (existing.phoneNumber !== phoneNumber) {
    return NextResponse.json(
      { error: 'This form was already submitted with a different phone number. Reload the page to start a new application.' },
      { status: 409 }
    );
  }
  return NextResponse.json({
    success: true,
    alreadySubmitted: true,
    application: {
      _id: existing._id,
      status: existing.status,
      eligibilityScore: existing.eligibilityScore,
      eligibilityStatus: existing.eligibilityStatus,
      documents: (existing.documents || []).map((d) => ({ kind: d.kind })),
    },
    eligibility: { score: existing.eligibilityScore, status: existing.eligibilityStatus },
  });
}

// LOS has no admin panel (INTEGRATION_BRIEF §6.3a): this route only accepts new
// applications. Listing, reviewing and deciding on them happen in the Lender CRM.

// GET used to list every application for the admin panel. Answer 404, as for
// any other removed admin route (not 405, which would say the route exists).
export function GET() {
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

// POST new application
export async function POST(request: Request) {
  try {
    // JSON, or multipart with the documents (lib/applicationRequest.ts).
    const parsed = await parseApplicationRequest(request);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    const files = parsed.files;

    await dbConnect();

    // Status, admin notes, eligibility, the CRM sync fields and the document
    // list are the server's to set. A submitted crmSyncStatus: "sent" must
    // never skip the CRM push.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- as request.json() gave before: validated field by field below
    const body = parsed.data as any;
    const data = body && typeof body === 'object' && !Array.isArray(body) ? stripServerOwnedFields(body) : body;

    // Multi-org (P5): the org of the apply link (orgSlug; none = the default org).
    // Unknown: 404; disabled or LOS off: 403, before anything is checked or stored.
    const applyOrg = await resolveApplyOrg(data && typeof data === 'object' ? data.orgSlug : undefined);
    if (data && typeof data === 'object') delete data.orgSlug;
    if (!applyOrg.ok) return NextResponse.json({ error: applyOrg.error, code: applyOrg.code }, { status: applyOrg.status });

    // The applicant must have verified their email (POST /api/otp/email/verify):
    // its signed token, for this same email. Checked before anything else, the
    // already-submitted answer included. The token itself is never stored.
    const emailCheck = verifyEmailToken(data?.emailVerificationToken);
    if (data && typeof data === 'object') delete data.emailVerificationToken;
    if (!emailCheck.ok) {
      return NextResponse.json(
        { error: 'Please verify your email address to submit the application.', code: 'EMAIL_NOT_VERIFIED', reason: emailCheck.reason },
        { status: 401 }
      );
    }
    if (typeof data.email !== 'string' || normalizeEmail(data.email) !== emailCheck.email) {
      return NextResponse.json(
        { error: 'The email address does not match the one you verified. Please verify this email address.', code: 'EMAIL_NOT_VERIFIED', reason: 'email-mismatch' },
        { status: 401 }
      );
    }
    // The email was verified on this org's link, not another org's.
    if (emailCheck.orgUid !== applyOrg.org.orgUid) {
      return NextResponse.json(
        { error: 'Please verify your email address to submit the application.', code: 'EMAIL_NOT_VERIFIED', reason: 'other-org' },
        { status: 401 }
      );
    }
    data.orgUid = applyOrg.org.orgUid;
    data.isEmailVerified = true;
    data.emailVerifiedAt = emailCheck.verifiedAt;

    // The same form sent again (lib/submissionKey.ts): the application already
    // stored is the answer. Checked first, so nothing is stored or pushed again.
    const submissionKey: unknown = data?.submissionKey;
    if (submissionKey !== undefined && submissionKey !== null && submissionKey !== '') {
      if (!isValidSubmissionKey(submissionKey)) {
        return NextResponse.json({ error: 'Invalid submissionKey', errors: { submissionKey: 'invalid' } }, { status: 400 });
      }
      const existing = await Application.findOne({ submissionKey });
      if (existing) {
        console.log('[applications] form already submitted, returning the stored application', String(existing._id));
        return alreadySubmittedResponse(existing, data.phoneNumber);
      }
    } else if (data && typeof data === 'object') {
      delete data.submissionKey;
    }

    // Bug 20: server-side DOB validation (calendar-accurate)
    if (data.dateOfBirth) {
      const dobError = validateDOB(data.dateOfBirth);
      if (dobError) {
        return NextResponse.json({ error: dobError }, { status: 400 });
      }
    }

    // UAT fix: email format validation
    const EMAIL_PATTERN = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;
    if (data.email && !EMAIL_PATTERN.test(data.email)) {
      return NextResponse.json({ error: 'Invalid email format' }, { status: 400 });
    }

    // employerName: required, max 50 chars
    const EMPLOYER_NAME_MAX_LENGTH = 50;
    if (!data.employerName || typeof data.employerName !== 'string' || !data.employerName.trim()) {
      return NextResponse.json({ error: 'Employer name is required' }, { status: 400 });
    }
    if (data.employerName.length > EMPLOYER_NAME_MAX_LENGTH) {
      return NextResponse.json({ error: `Employer name must not exceed ${EMPLOYER_NAME_MAX_LENGTH} characters` }, { status: 400 });
    }

    // loanAmount: type, finite, non-negative, spec maximum ₹100 Crore
    if (typeof data.loanAmount !== 'number' || !Number.isFinite(data.loanAmount) || data.loanAmount < 0) {
      return NextResponse.json({ error: 'Loan amount must be a valid non-negative number' }, { status: 400 });
    }
    const MAX_LOAN_AMOUNT = 1_00_00_00_000;
    if (data.loanAmount > MAX_LOAN_AMOUNT) {
      return NextResponse.json(
        { error: 'Loan amount must not exceed ₹1,00,00,00,000 (100 Crore)' },
        { status: 400 }
      );
    }

    // monthlyIncome: type, finite, positive (division-by-zero guard + spec maximum ₹5 Crore)
    if (typeof data.monthlyIncome !== 'number' || !Number.isFinite(data.monthlyIncome) || data.monthlyIncome <= 0) {
      return NextResponse.json({ error: 'Monthly income must be a valid positive number' }, { status: 400 });
    }
    const MAX_MONTHLY_INCOME = 5_00_00_000;
    if (data.monthlyIncome > MAX_MONTHLY_INCOME) {
      return NextResponse.json(
        { error: 'Monthly income must not exceed ₹5,00,00,000 (5 Crore)' },
        { status: 400 }
      );
    }

    // existingLoans[i].outstandingAmount: negative values can game analyzeDebtLoad eligibility score;
    // values above ₹500 crore are rejected as unrealistic.
    const MAX_OUTSTANDING_AMOUNT = 5_00_00_00_000;
    if (Array.isArray(data.existingLoans)) {
      for (const loan of data.existingLoans) {
        if (
          loan === null ||
          typeof loan !== 'object' ||
          typeof loan.outstandingAmount !== 'number' ||
          !Number.isFinite(loan.outstandingAmount) ||
          loan.outstandingAmount < 0
        ) {
          return NextResponse.json({ error: 'Invalid existing loan data' }, { status: 400 });
        }
        if (loan.outstandingAmount > MAX_OUTSTANDING_AMOUNT) {
          return NextResponse.json(
            { error: 'Outstanding loan amount must not exceed ₹5,00,00,00,000 (500 Crore)' },
            { status: 400 }
          );
        }
      }
    } else if (data.existingLoans !== undefined) {
      return NextResponse.json({ error: 'existingLoans must be an array' }, { status: 400 });
    }

    // expectedEMI: negative value is truthy → bypasses recalculation → games DTI/FOIR scores
    if (typeof data.expectedEMI !== 'number' || !Number.isFinite(data.expectedEMI) || data.expectedEMI < 0) {
      data.expectedEMI = 0;
    }

    // Bug 5: enforce type-specific loan minimums (fix: removed falsy-bypass for loanAmount === 0)
    const minAmount = data.loanType === 'secured' ? 100000 : 50000;
    if (data.loanAmount < minAmount) {
      return NextResponse.json(
        { error: `Minimum loan amount for ${data.loanType} loans is ${formatINR(minAmount)}` },
        { status: 400 }
      );
    }

    // Calculate EMI if not provided — use submitted interestRate, fall back to 12%
    if (!data.expectedEMI && data.loanAmount && data.preferredTenure) {
      const emiResult = calculateEMI(
        data.loanAmount,
        data.interestRate || 12,
        data.preferredTenure / 12,
        'monthly'
      );
      data.expectedEMI = emiResult.emi;
    }

    // Calculate eligibility
    const eligibilityResult = calculateEligibility(data);
    data.eligibilityScore = eligibilityResult.score;
    data.eligibilityStatus = eligibilityResult.status;

    // Everything the Lender CRM's intake would refuse is refused here, because
    // nobody in LOS would ever see a CRM rejection (crmRules.ts, same rules).
    const crmErrors = validateForCrm(data);
    if (Object.keys(crmErrors).length) {
      return NextResponse.json(
        { error: `Validation failed: ${Object.keys(crmErrors).join(', ')}`, errors: crmErrors },
        { status: 400 }
      );
    }

    // The documents: the ones the CRM requires for this applicant, each a real
    // PDF / JPG / PNG of at most 5 MB (lib/documentRules.ts, the CRM's rules).
    const documentErrors = checkUploadedDocuments(data, files);
    if (Object.keys(documentErrors).length) {
      return NextResponse.json(
        { error: `Validation failed: ${Object.keys(documentErrors).join(', ')}`, errors: documentErrors },
        { status: 400 }
      );
    }

    // P8: the org's storage limit (all apps together). Its documents are required, so a full org takes no application.
    const incoming = (Object.values(files) as UploadedDocument[]).reduce((n, f) => n + (f?.bytes?.length ?? 0), 0);
    const full = storageRefusal(applyOrg.org, incoming);
    if (full) return NextResponse.json({ error: full, code: 'storage_quota_exceeded' }, { status: 413 });

    // Files first (GridFS), under the application's id, then the application
    // with one entry per file. If anything fails, the files are removed again:
    // never a stored file without its application.
    const applicationId = new mongoose.Types.ObjectId();
    const documents: Array<Omit<IApplicationDocument, 'crmSyncAttempts' | 'crmLastError' | 'crmRetryable' | 'crmNextAttemptAt' | 'crmSyncLockedUntil' | 'crmDocumentId' | 'crmSyncedAt' | 'fileDeletedAt'>> = [];
    let application;
    try {
      for (const [kind, file] of Object.entries(files) as Array<[DocumentKind, UploadedDocument]>) {
        const contentType = detectDocumentType(file.bytes.subarray(0, 16))!;
        const documentId = new mongoose.Types.ObjectId();
        const clientDocumentId = `${applicationId}:${kind}:${documentId}`;
        const filename = `${kind}${extensionForType(contentType)}`;
        const stored = await saveDocument({ applicationId: String(applicationId), kind, clientDocumentId, filename, contentType, bytes: file.bytes });
        documents.push({
          _id: documentId, kind, clientDocumentId, fileId: stored.fileId, filename, contentType,
          size: stored.size, sha256: stored.sha256, crmSyncStatus: 'pending',
        });
      }

      // Create application. It is saved first, as pending for the CRM.
      data._id = applicationId;
      data.documents = documents;
      data.crmSyncStatus = 'pending';
      // The unique submissionKey index must exist before the insert it guards.
      if (data.submissionKey) await Application.init();
      application = await Application.create(data);
    } catch (err) {
      await Promise.all(documents.map((d) => deleteDocument(d.fileId).catch(() => {})));
      // The same form sent twice at once: the other request stored it first.
      if (data.submissionKey && isDuplicateSubmissionKeyError(err)) {
        const winner = await Application.findOne({ submissionKey: data.submissionKey });
        if (winner) {
          console.log('[applications] form submitted twice at once, returning the first', String(winner._id));
          return alreadySubmittedResponse(winner, data.phoneNumber);
        }
      }
      throw err;
    }

    // Then pushed to the Lender CRM AFTER the applicant has their answer: a
    // CRM that is down or slow never shows up as an error here. A failed push
    // is retried by POST /api/integrations/crm/retry. Without CRM config the
    // application simply stays pending until it is configured.
    if (getCrmConfig()) {
      const id = String(application._id);
      // The lead first, then its documents (they need the lead to exist).
      // A document failure is recorded on that document only.
      runAfterResponse('crm-push', async () => {
        await syncApplication(id);
        await syncApplicationDocuments(id);
      });
    }

    // The stored-file details stay on the server.
    const shown = typeof application.toObject === 'function' ? application.toObject() : { ...application };
    shown.documents = documents.map((d) => ({ kind: d.kind }));
    return NextResponse.json({
      success: true,
      application: shown,
      eligibility: eligibilityResult,
    });
  } catch (error) {
    console.error('Error creating application:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Failed to create application', details: errorMessage },
      { status: 500 }
    );
  }
}
