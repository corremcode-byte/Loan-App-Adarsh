import { NextResponse } from 'next/server';
import { suiteEnabled } from '@/lib/suite/config';
import { checkConsoleSignature, isOrgUid, orgUsage } from '@/lib/consoleLink';
import { findOrgByUid } from '@/lib/orgs';

/**
 * GET /api/internal/console/orgs/:id/usage -- the org's applications and the
 * bytes of their stored documents, for the Console dashboard. Signed.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Suite mode: orgs come from the suite, the Correm Console is shut down; this route is gone.
  if (suiteEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const signed = checkConsoleSignature(request, '');
  if (!signed.ok) return NextResponse.json({ error: signed.message }, { status: signed.status });
  const { id } = await params;
  if (!isOrgUid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const orgUid = id.toLowerCase();
    if (!(await findOrgByUid(orgUid))) return NextResponse.json({ error: 'No such org' }, { status: 404 });
    return NextResponse.json({ success: true, usage: await orgUsage(orgUid) });
  } catch (err) {
    console.error('[console] usage failed:', err);
    return NextResponse.json({ error: 'Could not read usage' }, { status: 500 });
  }
}
