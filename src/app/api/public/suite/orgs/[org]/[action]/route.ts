import { NextResponse } from 'next/server';
import { requireSuiteSignature } from '@/lib/suite/http';
import { deleteOrg, exportOrg, OrgDataError, restoreCommit, restorePart, summary } from '@/lib/suite/orgdata';
import { suiteReady } from '@/lib/suite/store';

/**
 * POST /api/public/suite/orgs/<suite org>/summary | export | delete | restore[?part=N | ?commit=<sha256>]
 * Signed by the suite (x-suite-signature over the path with its query and the raw body). See lib/suite/orgdata.ts.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ org: string; action: string }> }) {
  const gate = await requireSuiteSignature(request);
  if (!gate.ok) return gate.response;
  const { org: rawOrg, action } = await params;
  if (!/^\d{1,12}$/.test(rawOrg) || Number(rawOrg) <= 0) return NextResponse.json({ error: 'Invalid organisation id' }, { status: 400 });
  const org = Number(rawOrg);
  if (!(await suiteReady())) return NextResponse.json({ error: 'LOS is not ready for the suite yet (database step pending)' }, { status: 503 });
  try {
    switch (action) {
      case 'summary':
        return NextResponse.json(await summary(org));
      case 'export': {
        const tar = await exportOrg(org);
        return new NextResponse(new Uint8Array(tar), {
          headers: { 'content-type': 'application/x-tar', 'content-disposition': `attachment; filename="los-org-${org}.tar"`, 'content-length': String(tar.length) },
        });
      }
      case 'delete':
        return NextResponse.json(await deleteOrg(org));
      case 'restore': {
        const q = new URL(request.url).searchParams;
        const part = q.get('part'), commit = q.get('commit');
        if (part !== null) {
          if (!/^\d{1,6}$/.test(part)) throw new OrgDataError('Bad part');
          return NextResponse.json(await restorePart(org, Number(part), gate.value));
        }
        if (!commit || !/^[0-9a-f]{64}$/.test(commit)) throw new OrgDataError('part or commit is required');
        return NextResponse.json(await restoreCommit(org, commit));
      }
      default:
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
  } catch (e) {
    if (e instanceof OrgDataError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(`[suite] org ${org} ${action} failed:`, e instanceof Error ? e.name : 'error');
    return NextResponse.json({ error: `LOS could not ${action} this organisation` }, { status: 500 });
  }
}
