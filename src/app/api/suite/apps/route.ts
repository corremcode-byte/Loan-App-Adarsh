import { NextResponse, type NextRequest } from 'next/server';
import { launcher, SuiteError } from '@/lib/suite/client';
import { requireStaff } from '@/lib/suite/http';

export const dynamic = 'force-dynamic';

/** GET /api/suite/apps -- the suite launcher (app switcher) for this person and org; [] when the suite is unreachable. */
export async function GET(request: NextRequest) {
  const gate = await requireStaff(request);
  if (!gate.ok) return gate.response;
  try {
    return NextResponse.json(await launcher(gate.value.suiteUserId, gate.value.suiteOrgId));
  } catch (e) {
    console.warn('[suite] app switcher unavailable', e instanceof SuiteError ? e.status : 'error');
    return NextResponse.json([]);
  }
}
