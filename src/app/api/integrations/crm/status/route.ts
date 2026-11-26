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
 * rejected, and when the next try is due. No names, contacts or KYC.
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
  });
}
