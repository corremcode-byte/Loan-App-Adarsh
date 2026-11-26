import { NextResponse } from 'next/server';
import { retryDueApplications } from '@/lib/crmSync';
import { checkCronSecret } from '@/lib/cronSecret';
import { retryDueDocuments } from '@/lib/crmDocumentSync';

/**
 * POST /api/integrations/crm/retry — for a server cron.
 *
 * Retries every application whose CRM push is pending or failed and may still
 * be retried (not a CRM validation failure, fewer than 10 tries, backoff
 * passed), then every due document of an application whose lead is in the
 * CRM (lib/crmDocumentSync.ts), in that order, so a lead sent in this run
 * gets its documents in the same run. Protected by x-cron-secret = CRM_RETRY_CRON_SECRET (lib/cronSecret.ts).
 *
 *   curl -X POST -H "x-cron-secret: $CRM_RETRY_CRON_SECRET" https://<los>/api/integrations/crm/retry
 */
export async function POST(request: Request) {
  const refused = checkCronSecret(request);
  if (refused) return refused;

  const summary = await retryDueApplications();
  const documents = await retryDueDocuments();
  return NextResponse.json({ ...summary, documents });
}
