import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { checkCronSecret } from '@/lib/cronSecret';

/**
 * GET /api/integrations/crm/status — how the push to the Lender CRM is doing,
 * for ops (LOS has no admin panel). Protected by x-cron-secret.
 *
 * Counts by sync status, and for each failed application only its id and the
 * sync facts: attempts, whether the cron still retries it, the scrubbed error
 * (status / reason, never applicant data), the names of the fields the CRM
 * rejected, and when the next try is due. The same for documents: counts by
 * sync status, how many wait for their lead, how many LOS still stores, and
 * each failed one by application id, document id and kind. No names,
 * contacts, KYC, file names or file contents.
 *
 *   curl -H "x-cron-secret: $CRM_RETRY_CRON_SECRET" https://<los>/api/integrations/crm/status
 */
const MAX_FAILED_LISTED = 200;
const STUCK_PENDING_MINUTES = 15;

export async function GET(request: Request) {
  const refused = checkCronSecret(request);
  if (refused) return refused;

  await dbConnect();
  const byStatus = await Application.aggregate<{ _id: string; count: number }>([
    { $group: { _id: { $ifNull: ['$crmSyncStatus', 'pending'] }, count: { $sum: 1 } } },
  ]);
  const counts = { pending: 0, sent: 0, failed: 0, ...Object.fromEntries(byStatus.map((s) => [s._id, s.count])) };

  const stuckBefore = new Date(Date.now() - STUCK_PENDING_MINUTES * 60_000);
  const pendingOlderThan15Min = await Application.countDocuments({ crmSyncStatus: 'pending', createdAt: { $lt: stuckBefore } });

  const failed = await Application.find({ crmSyncStatus: 'failed' })
    .sort({ updatedAt: -1 })
    .limit(MAX_FAILED_LISTED)
    .select('_id crmSyncAttempts crmRetryable crmLastError crmValidationErrors crmNextAttemptAt updatedAt')
    .lean<Array<{
      _id: unknown; crmSyncAttempts?: number; crmRetryable?: boolean; crmLastError?: string;
      crmValidationErrors?: Record<string, string[]> | null; crmNextAttemptAt?: Date | null; updatedAt?: Date;
    }>>();

  // Documents: one row per uploaded file.
  const docRows = await Application.aggregate<{ _id: { status: string; leadSent: boolean }; count: number; stored: number }>([
    { $match: { 'documents.0': { $exists: true } } },
    { $unwind: '$documents' },
    {
      $group: {
        _id: { status: '$documents.crmSyncStatus', leadSent: { $eq: ['$crmSyncStatus', 'sent'] } },
        count: { $sum: 1 },
        stored: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$documents.fileDeletedAt', null] }, null] }, 1, 0] } },
      },
    },
  ]);
  const documentCounts = { pending: 0, sent: 0, failed: 0 };
  let waitingForLead = 0;
  let storedInLos = 0;
  for (const r of docRows) {
    const key = r._id.status as keyof typeof documentCounts;
    if (key in documentCounts) documentCounts[key] += r.count;
    if (!r._id.leadSent && key !== 'sent') waitingForLead += r.count;
    storedInLos += r.stored;
  }
  const failedDocs = await Application.aggregate<{
    applicationId: unknown; documentId: unknown; kind: string; attempts?: number; retryable?: boolean;
    error?: string; nextAttemptAt?: Date | null;
  }>([
    { $match: { 'documents.crmSyncStatus': 'failed' } },
    { $unwind: '$documents' },
    { $match: { 'documents.crmSyncStatus': 'failed' } },
    { $sort: { updatedAt: -1 } },
    { $limit: MAX_FAILED_LISTED },
    {
      $project: {
        _id: 0, applicationId: '$_id', documentId: '$documents._id', kind: '$documents.kind',
        attempts: '$documents.crmSyncAttempts', retryable: '$documents.crmRetryable',
        error: '$documents.crmLastError', nextAttemptAt: '$documents.crmNextAttemptAt',
      },
    },
  ]);

  return NextResponse.json({
    counts,
    pendingOlderThan15Min,
    failed: failed.map((a) => ({
      id: String(a._id),
      attempts: a.crmSyncAttempts ?? 0,
      autoRetry: a.crmRetryable !== false && (a.crmSyncAttempts ?? 0) < 10,
      error: a.crmLastError || '',
      rejectedFields: a.crmValidationErrors ? Object.keys(a.crmValidationErrors) : [],
      nextAttemptAt: a.crmNextAttemptAt ?? null,
      lastTriedAt: a.updatedAt ?? null,
    })),
    failedListed: failed.length,
    failedListLimit: MAX_FAILED_LISTED,
    documents: {
      counts: documentCounts,
      waitingForLead,
      storedInLos,
      keptAfterSync: (process.env.LOS_KEEP_DOCS_AFTER_SYNC || '').trim().toLowerCase() === 'true',
      failed: failedDocs.map((d) => ({
        applicationId: String(d.applicationId),
        documentId: String(d.documentId),
        kind: d.kind,
        attempts: d.attempts ?? 0,
        autoRetry: d.retryable !== false && (d.attempts ?? 0) < 10,
        error: d.error || '',
        nextAttemptAt: d.nextAttemptAt ?? null,
      })),
      failedListed: failedDocs.length,
    },
  });
}
