import { NextResponse } from 'next/server';
import { retryDueApplications } from '@/lib/crmSync';
import { checkCronSecret } from '@/lib/cronSecret';

/**
 * POST /api/integrations/crm/retry — for a server cron.
 *
 * Retries every application whose CRM push is pending or failed and may still
 * be retried (not a CRM validation failure, fewer than 10 tries, backoff
 * passed). Protected by x-cron-secret = CRM_RETRY_CRON_SECRET (lib/cronSecret.ts).
 *
 *   curl -X POST -H "x-cron-secret: $CRM_RETRY_CRON_SECRET" https://<los>/api/integrations/crm/retry
 */
export async function POST(request: Request) {
  const refused = checkCronSecret(request);
  if (refused) return refused;

  const summary = await retryDueApplications();
  return NextResponse.json(summary);
}
