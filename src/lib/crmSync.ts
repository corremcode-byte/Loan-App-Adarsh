/**
 * Pushing LOS applications to the Lender CRM, and recording the outcome on the
 * application (crmSyncStatus / crmLeadId / ...). Used right after a submit
 * (POST /api/applications, via after()), by the cron retry
 * (POST /api/integrations/crm/retry) and by the admin "Retry CRM sync" button.
 *
 * Never throws: the applicant must never see a CRM problem.
 */
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { mapApplicationToCrmIntake, pushToCrm, getCrmConfig, type CrmPushResult, type LosApplicationForCrm, type FetchLike } from '@/lib/crmClient';
import { CORREM_ORG_UID } from '@/lib/orgIds';
import { checkDbGuard } from '@/lib/dbGuard';

export const MAX_CRM_ATTEMPTS = 10;
const LEASE_MS = 60_000;
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;

/** Wait before the next automatic try: 1 min after the 1st failure, doubling, at most 6 h. */
export function crmBackoffMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), MAX_BACKOFF_MS);
}

export type SyncOutcome =
  | { outcome: 'sent'; leadId: string; alreadyExisted: boolean }
  | { outcome: 'failed'; retryable: boolean; error: string; attempts: number }
  | { outcome: 'skipped'; reason: 'already-sent' | 'in-progress' | 'not-found' | 'not-configured' | 'db-guard' | 'org-not-linked' };

interface SyncOptions {
  /** Admin retry: also retries validation failures and ones past MAX_CRM_ATTEMPTS. */
  force?: boolean;
  now?: Date;
  /** Tests only: a stand-in for fetch. */
  fetchImpl?: FetchLike;
}

async function syncApplicationUnsafe(id: string, { force = false, now = new Date(), fetchImpl }: SyncOptions = {}): Promise<SyncOutcome> {
  const guard = checkDbGuard('crm-push');
  if (!guard.allowed) {
    console.warn(`[crm-sync] push skipped: ${guard.reason}`);
    return { outcome: 'skipped', reason: 'db-guard' };
  }
  const config = getCrmConfig();
  if (!config) {
    console.warn('[crm-sync] push skipped: CRM_INTAKE_URL / CRM_INTAKE_API_KEY not set; the application stays pending');
    return { outcome: 'skipped', reason: 'not-configured' };
  }
  if (!mongoose.isValidObjectId(id)) return { outcome: 'skipped', reason: 'not-found' };

  await dbConnect();

  // Multi-org (P5): the CRM intake is Correm's until P6 gives each org its own
  // signed link. Another org's application waits (pending, untouched) instead
  // of landing in Correm's CRM. Old applications without an org are Correm's.
  const owner = await Application.findById(id).select('orgUid').lean<{ orgUid?: string }>();
  if (!owner) return { outcome: 'skipped', reason: 'not-found' };
  if (owner.orgUid && owner.orgUid !== CORREM_ORG_UID) return { outcome: 'skipped', reason: 'org-not-linked' };

  // Claim a short lease: a second push of the same application (the cron and
  // the after() push, or two cron runs) waits for this one instead of racing it.
  const claimed = await Application.findOneAndUpdate(
    {
      _id: id,
      crmSyncStatus: { $ne: 'sent' },
      $or: [{ crmSyncLockedUntil: null }, { crmSyncLockedUntil: { $lt: now } }],
    },
    { $set: { crmSyncLockedUntil: new Date(now.getTime() + LEASE_MS) } },
    { new: true }
  ).lean<LosApplicationForCrm & { crmSyncAttempts?: number; crmRetryable?: boolean }>();

  if (!claimed) {
    const current = await Application.findById(id).select('crmSyncStatus').lean<{ crmSyncStatus?: string }>();
    if (!current) return { outcome: 'skipped', reason: 'not-found' };
    return { outcome: 'skipped', reason: current.crmSyncStatus === 'sent' ? 'already-sent' : 'in-progress' };
  }
  if (!force && (claimed.crmRetryable === false || (claimed.crmSyncAttempts || 0) >= MAX_CRM_ATTEMPTS)) {
    await Application.updateOne({ _id: id }, { $set: { crmSyncLockedUntil: null } });
    return { outcome: 'skipped', reason: 'in-progress' };
  }

  const result: CrmPushResult = await pushToCrm(mapApplicationToCrmIntake(claimed), config, fetchImpl ? { fetchImpl } : {});

  if (result.ok) {
    await Application.updateOne({ _id: id }, {
      $set: {
        crmLeadId: result.leadId, crmSyncStatus: 'sent', crmSyncedAt: new Date(), crmLastError: '',
        crmValidationErrors: null, crmNextAttemptAt: null, crmRetryable: true, crmSyncLockedUntil: null,
      },
    });
    console.log(`[crm-sync] application ${id} sent to CRM${result.alreadyExisted ? ' (already there)' : ''}`);
    return { outcome: 'sent', leadId: result.leadId, alreadyExisted: result.alreadyExisted };
  }

  const attempts = (claimed.crmSyncAttempts || 0) + 1;
  const waitMs = Math.max(crmBackoffMs(attempts), (result.retryAfterSeconds || 0) * 1000);
  await Application.updateOne({ _id: id }, {
    $set: {
      crmSyncStatus: 'failed', crmSyncAttempts: attempts, crmLastError: result.error, crmRetryable: result.retryable,
      crmValidationErrors: result.fieldErrors || null,
      crmNextAttemptAt: result.retryable && attempts < MAX_CRM_ATTEMPTS ? new Date(now.getTime() + waitMs) : null,
      crmSyncLockedUntil: null,
    },
  });
  console.warn(`[crm-sync] application ${id} not sent (attempt ${attempts}): ${result.error}`);
  return { outcome: 'failed', retryable: result.retryable, error: result.error, attempts };
}

/** One push for one application. Never throws. */
export async function syncApplication(id: string, options: SyncOptions = {}): Promise<SyncOutcome> {
  try {
    return await syncApplicationUnsafe(id, options);
  } catch (err) {
    // A database problem: leave the application as it is; the cron tries again.
    console.error(`[crm-sync] application ${id}: ${err instanceof Error ? err.name : 'error'} during push`);
    return { outcome: 'failed', retryable: true, error: 'LOS could not record the CRM push', attempts: 0 };
  }
}

export interface RetrySummary {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
  reason?: string;
}

/**
 * The cron's job: every pending or failed application that may still be retried
 * (not a validation failure, fewer than MAX_CRM_ATTEMPTS tries) and whose backoff
 * has passed, oldest first.
 */
export async function retryDueApplications({ limit = 50, now = new Date(), fetchImpl }: { limit?: number; now?: Date; fetchImpl?: SyncOptions['fetchImpl'] } = {}): Promise<RetrySummary> {
  const guard = checkDbGuard('crm-push');
  if (!guard.allowed) return { checked: 0, sent: 0, failed: 0, skipped: 0, reason: guard.reason };
  if (!getCrmConfig()) return { checked: 0, sent: 0, failed: 0, skipped: 0, reason: 'CRM_INTAKE_URL / CRM_INTAKE_API_KEY not set' };

  await dbConnect();
  const due = await Application.find({
    crmSyncStatus: { $in: ['pending', 'failed'] },
    orgUid: { $in: [CORREM_ORG_UID, null] }, // P5: only Correm's until P6 (see syncApplicationUnsafe)
    crmRetryable: { $ne: false },
    crmSyncAttempts: { $lt: MAX_CRM_ATTEMPTS },
    $or: [{ crmNextAttemptAt: null }, { crmNextAttemptAt: { $lte: now } }],
  }).sort({ createdAt: 1 }).limit(limit).select('_id').lean<Array<{ _id: unknown }>>();

  const summary: RetrySummary = { checked: due.length, sent: 0, failed: 0, skipped: 0 };
  for (const { _id } of due) {
    const r = await syncApplication(String(_id), { now, fetchImpl });
    if (r.outcome === 'sent') summary.sent += 1;
    else if (r.outcome === 'failed') summary.failed += 1;
    else summary.skipped += 1;
  }
  return summary;
}
