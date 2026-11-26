import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { syncApplication } from '@/lib/crmSync';
import { checkCronSecret } from '@/lib/cronSecret';

/**
 * POST /api/applications/:id/crm-sync — push ONE application to the CRM now,
 * including one the cron has stopped retrying (a CRM validation failure, or
 * 10 failed tries). For ops, after a fix on the CRM side; the ids come from
 * GET /api/integrations/crm/status. Protected by x-cron-secret (LOS has no
 * admin sessions any more). Answers with the outcome and the application's
 * CRM sync fields only, never applicant data.
 *
 *   curl -X POST -H "x-cron-secret: $CRM_RETRY_CRON_SECRET" https://<los>/api/applications/<id>/crm-sync
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const refused = checkCronSecret(request);
  if (refused) return refused;

  const { id } = await params;
  const result = await syncApplication(id, { force: true });
  if (result.outcome === 'skipped' && result.reason === 'not-found') {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  await dbConnect();
  const crm = await Application.findById(id)
    .select('-_id crmLeadId crmSyncStatus crmSyncAttempts crmLastError crmSyncedAt crmRetryable crmValidationErrors crmNextAttemptAt')
    .lean();
  return NextResponse.json({ result, crm });
}
