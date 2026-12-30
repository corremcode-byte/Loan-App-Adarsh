/**
 * Sending an application's uploaded documents to the Lender CRM
 * (EXTERNAL_INTAKE.md section 10), after its lead (crmSync.ts):
 *
 *   - Only once the lead is in the CRM (crmSyncStatus 'sent'): the documents
 *     endpoint needs the lead to exist. Until then documents simply wait.
 *   - Each document has its own sync state, attempts and backoff, on
 *     application.documents[]. A document that fails never touches the
 *     lead's own sync fields.
 *   - Same retry rules as the lead: backoff 1 min doubling to 6 h, at most
 *     MAX_CRM_ATTEMPTS automatic tries, a short lease so two pushes of the
 *     same document never run at once, and the CRM's clientDocumentId
 *     idempotency so a repeat never makes a second copy there.
 *   - After the CRM confirms a document, LOS deletes its own copy from GridFS,
 *     unless LOS_KEEP_DOCS_AFTER_SYNC=true.
 *
 * Never throws.
 */
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Application, { type IApplicationDocument } from '@/models/Application';
import { getCrmConfig, pushDocumentToCrm, type FetchLike } from '@/lib/crmClient';
import { crmLinkFor } from '@/lib/suite/crmLink';
import { checkDbGuard } from '@/lib/dbGuard';
import { MAX_CRM_ATTEMPTS, crmBackoffMs } from '@/lib/crmSync';
import { readDocumentForCrmPush, deleteDocument } from '@/lib/documentStore';

const LEASE_MS = 120_000;

export function keepDocsAfterSync(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.LOS_KEEP_DOCS_AFTER_SYNC || '').trim().toLowerCase() === 'true';
}

export type DocumentSyncOutcome =
  | { kind: string; outcome: 'sent'; alreadyReceived: boolean; deletedFromLos: boolean }
  | { kind: string; outcome: 'failed'; retryable: boolean; error: string; attempts: number }
  | { kind: string; outcome: 'skipped'; reason: 'in-progress' | 'not-due' };

export interface ApplicationDocumentsResult {
  outcome: 'done' | 'skipped';
  reason?: 'lead-not-sent' | 'not-found' | 'not-configured' | 'db-guard' | 'no-documents';
  documents: DocumentSyncOutcome[];
}

interface Options {
  /** One-application ops sync: also retries documents the cron gave up on. */
  force?: boolean;
  now?: Date;
  fetchImpl?: FetchLike;
}

type LeanDoc = IApplicationDocument & { _id: mongoose.Types.ObjectId };

const isDue = (d: LeanDoc, now: Date, force: boolean) =>
  d.crmSyncStatus !== 'sent' &&
  (force || (d.crmRetryable !== false && (d.crmSyncAttempts || 0) < MAX_CRM_ATTEMPTS && (!d.crmNextAttemptAt || d.crmNextAttemptAt <= now)));

async function syncOneDocument(appId: string, orgUid: string, doc: LeanDoc, { now = new Date(), fetchImpl }: Options): Promise<DocumentSyncOutcome> {
  const config = getCrmConfig()!;
  // Lease this one document.
  const claimed = await Application.updateOne(
    {
      _id: appId,
      documents: {
        $elemMatch: {
          _id: doc._id,
          crmSyncStatus: { $ne: 'sent' },
          $or: [{ crmSyncLockedUntil: null }, { crmSyncLockedUntil: { $lt: now } }],
        },
      },
    },
    { $set: { 'documents.$.crmSyncLockedUntil': new Date(now.getTime() + LEASE_MS) } }
  );
  if (!claimed.modifiedCount) return { kind: doc.kind, outcome: 'skipped', reason: 'in-progress' };

  const setOnDoc = (fields: Record<string, unknown>) => Application.updateOne(
    { _id: appId, 'documents._id': doc._id },
    { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`documents.$.${k}`, v])) }
  );
  const fail = async (retryable: boolean, error: string, retryAfterSeconds?: number): Promise<DocumentSyncOutcome> => {
    const attempts = (doc.crmSyncAttempts || 0) + 1;
    const waitMs = Math.max(crmBackoffMs(attempts), (retryAfterSeconds || 0) * 1000);
    await setOnDoc({
      crmSyncStatus: 'failed', crmSyncAttempts: attempts, crmLastError: error, crmRetryable: retryable,
      crmNextAttemptAt: retryable && attempts < MAX_CRM_ATTEMPTS ? new Date(now.getTime() + waitMs) : null,
      crmSyncLockedUntil: null,
    });
    console.warn(`[crm-docs] application ${appId} ${doc.kind} not sent (attempt ${attempts}): ${error}`);
    return { kind: doc.kind, outcome: 'failed', retryable, error, attempts };
  };

  let bytes: Buffer | null;
  try {
    bytes = doc.fileDeletedAt ? null : await readDocumentForCrmPush(doc.fileId);
  } catch {
    return fail(true, 'LOS could not read the stored file');
  }
  if (!bytes) return fail(false, 'The file is no longer stored in LOS');

  const link = await crmLinkFor(orgUid, { now: now.getTime() });
  if (!link.ok) return fail(link.retryable, link.error);
  const result = await pushDocumentToCrm(
    { externalId: appId, orgUid, kind: doc.kind, clientDocumentId: doc.clientDocumentId, filename: doc.filename, contentType: doc.contentType, bytes },
    { ...config, extraHeaders: link.headers },
    fetchImpl ? { fetchImpl } : {}
  );
  if (!result.ok) return fail(result.retryable, result.error, result.retryAfterSeconds);

  await setOnDoc({
    crmSyncStatus: 'sent', crmDocumentId: result.documentId, crmSyncedAt: new Date(), crmLastError: '',
    crmRetryable: true, crmNextAttemptAt: null, crmSyncLockedUntil: null,
  });
  let deletedFromLos = false;
  if (!keepDocsAfterSync()) {
    try {
      await deleteDocument(doc.fileId);
      await setOnDoc({ fileDeletedAt: new Date() });
      deletedFromLos = true;
    } catch {
      // The CRM has it; a leftover copy is cleaned up by the next run's sweep (deleteConfirmedCopies).
      console.warn(`[crm-docs] application ${appId} ${doc.kind}: sent, but the LOS copy could not be deleted yet`);
    }
  }
  console.log(`[crm-docs] application ${appId} ${doc.kind} sent to CRM${result.alreadyReceived ? ' (already there)' : ''}`);
  return { kind: doc.kind, outcome: 'sent', alreadyReceived: result.alreadyReceived, deletedFromLos };
}

async function syncApplicationDocumentsUnsafe(id: string, options: Options = {}): Promise<ApplicationDocumentsResult> {
  const { force = false, now = new Date() } = options;
  const guard = checkDbGuard('crm-push');
  if (!guard.allowed) return { outcome: 'skipped', reason: 'db-guard', documents: [] };
  if (!getCrmConfig()) return { outcome: 'skipped', reason: 'not-configured', documents: [] };
  if (!mongoose.isValidObjectId(id)) return { outcome: 'skipped', reason: 'not-found', documents: [] };

  await dbConnect();
  const app = await Application.findById(id).select('orgUid crmSyncStatus documents').lean<{ orgUid?: string; crmSyncStatus?: string; documents?: LeanDoc[] }>();
  if (!app) return { outcome: 'skipped', reason: 'not-found', documents: [] };
  if (!app.documents?.length) return { outcome: 'skipped', reason: 'no-documents', documents: [] };
  if (app.crmSyncStatus !== 'sent') return { outcome: 'skipped', reason: 'lead-not-sent', documents: [] };

  const results: DocumentSyncOutcome[] = [];
  for (const doc of app.documents) {
    if (doc.crmSyncStatus === 'sent') continue;
    if (!isDue(doc, now, force)) {
      results.push({ kind: doc.kind, outcome: 'skipped', reason: 'not-due' });
      continue;
    }
    results.push(await syncOneDocument(id, String(app.orgUid || ''), doc, options));
  }
  return { outcome: 'done', documents: results };
}

/** Push every due document of one application (after its lead). Never throws. */
export async function syncApplicationDocuments(id: string, options: Options = {}): Promise<ApplicationDocumentsResult> {
  try {
    return await syncApplicationDocumentsUnsafe(id, options);
  } catch (err) {
    console.error(`[crm-docs] application ${id}: ${err instanceof Error ? err.name : 'error'} during document push`);
    return { outcome: 'skipped', reason: 'not-found', documents: [] };
  }
}

/**
 * Copies the CRM already confirmed but LOS still holds (a delete that failed
 * right after the push), when LOS_KEEP_DOCS_AFTER_SYNC is not true.
 */
async function deleteConfirmedCopies(limit: number): Promise<number> {
  if (keepDocsAfterSync()) return 0;
  const apps = await Application.find({ documents: { $elemMatch: { crmSyncStatus: 'sent', fileDeletedAt: null } } })
    .limit(limit).select('_id documents').lean<Array<{ _id: unknown; documents: LeanDoc[] }>>();
  let deleted = 0;
  for (const app of apps) {
    for (const d of app.documents.filter((x) => x.crmSyncStatus === 'sent' && !x.fileDeletedAt)) {
      try {
        await deleteDocument(d.fileId);
        await Application.updateOne({ _id: app._id, 'documents._id': d._id }, { $set: { 'documents.$.fileDeletedAt': new Date() } });
        deleted += 1;
      } catch {
        // Next run.
      }
    }
  }
  return deleted;
}

export interface DocumentRetrySummary {
  applications: number;
  sent: number;
  failed: number;
  skipped: number;
  deletedLeftovers: number;
  reason?: string;
}

/**
 * The cron's document job, run after the lead retries: every application
 * whose lead is in the CRM and that has a document still due, oldest first.
 */
export async function retryDueDocuments({ limit = 50, now = new Date(), fetchImpl }: { limit?: number; now?: Date; fetchImpl?: FetchLike } = {}): Promise<DocumentRetrySummary> {
  const empty = { applications: 0, sent: 0, failed: 0, skipped: 0, deletedLeftovers: 0 };
  const guard = checkDbGuard('crm-push');
  if (!guard.allowed) return { ...empty, reason: guard.reason };
  if (!getCrmConfig()) return { ...empty, reason: 'CRM_INTAKE_URL / CRM_INTAKE_API_KEY not set' };

  try {
    await dbConnect();
    const due = await Application.find({
      crmSyncStatus: 'sent',
      documents: {
        $elemMatch: {
          crmSyncStatus: { $in: ['pending', 'failed'] },
          crmRetryable: { $ne: false },
          crmSyncAttempts: { $lt: MAX_CRM_ATTEMPTS },
          $or: [{ crmNextAttemptAt: null }, { crmNextAttemptAt: { $lte: now } }],
        },
      },
    }).sort({ createdAt: 1 }).limit(limit).select('_id').lean<Array<{ _id: unknown }>>();

    const summary: DocumentRetrySummary = { ...empty, applications: due.length };
    for (const { _id } of due) {
      const r = await syncApplicationDocuments(String(_id), { now, fetchImpl });
      for (const d of r.documents) {
        if (d.outcome === 'sent') summary.sent += 1;
        else if (d.outcome === 'failed') summary.failed += 1;
        else summary.skipped += 1;
      }
    }
    summary.deletedLeftovers = await deleteConfirmedCopies(limit);
    return summary;
  } catch (err) {
    console.error(`[crm-docs] retry run: ${err instanceof Error ? err.name : 'error'}`);
    return { ...empty, reason: 'LOS could not read the applications' };
  }
}
