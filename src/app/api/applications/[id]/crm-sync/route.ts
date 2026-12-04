import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { syncApplication } from '@/lib/crmSync';
import { checkCronSecret } from '@/lib/cronSecret';
import { syncApplicationDocuments } from '@/lib/crmDocumentSync';

/**
 * POST /api/applications/:id/crm-sync — push ONE application to the CRM now,
 * then its documents, including ones the cron has stopped retrying (a CRM validation failure, or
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

  const documentsResult = await syncApplicationDocuments(id, { force: true });

  await dbConnect();
  const crm = await Application.findById(id)
    .select('-_id crmLeadId crmSyncStatus crmSyncAttempts crmLastError crmSyncedAt crmRetryable crmValidationErrors crmNextAttemptAt documents')
    .lean<Record<string, unknown> & { documents?: Array<Record<string, unknown>> }>();
  // Per document: the kind and its sync facts only.
  const documents = (crm?.documents || []).map((d) => ({
    id: String(d._id), kind: d.kind, crmSyncStatus: d.crmSyncStatus, crmSyncAttempts: d.crmSyncAttempts,
    crmLastError: d.crmLastError, crmRetryable: d.crmRetryable, crmNextAttemptAt: d.crmNextAttemptAt,
    crmDocumentId: d.crmDocumentId, crmSyncedAt: d.crmSyncedAt, deletedFromLos: !!d.fileDeletedAt,
  }));
  return NextResponse.json({ result, documentsResult, crm: crm ? { ...crm, documents } : crm });
}
