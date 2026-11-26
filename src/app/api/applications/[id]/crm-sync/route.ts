import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { requireAdminRole } from '@/lib/apiAuth';
import { syncApplication } from '@/lib/crmSync';

/**
 * POST /api/applications/:id/crm-sync — the admin "Retry CRM sync" button.
 * Pushes this one application now, including one the cron has stopped retrying
 * (a CRM validation failure, or 10 failed tries). Answers with the outcome and
 * the application's CRM fields as they are now.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminRole();
  if (auth.error) return auth.error;

  const { id } = await params;
  const result = await syncApplication(id, { force: true });
  if (result.outcome === 'skipped' && result.reason === 'not-found') {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  await dbConnect();
  const crm = await Application.findById(id)
    .select('crmLeadId crmSyncStatus crmSyncAttempts crmLastError crmSyncedAt crmRetryable crmValidationErrors crmNextAttemptAt')
    .lean();
  return NextResponse.json({ result, crm });
}
