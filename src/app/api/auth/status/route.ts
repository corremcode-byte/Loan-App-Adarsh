import { NextResponse, type NextRequest } from 'next/server';
import { requireSuite } from '@/lib/suite/http';
import { loadSession } from '@/lib/suite/sessions';

export const dynamic = 'force-dynamic';

/** GET /api/auth/status -- {suite: {url, login}, signed_in, org_name, role} (suite mode only). */
export async function GET(request: NextRequest) {
  const gate = requireSuite();
  if (!gate.ok) return gate.response;
  const s = await loadSession(request);
  return NextResponse.json(
    { suite: { url: gate.value.url, login: '/api/auth/sso/start' }, signed_in: !!s, org_name: s?.orgName ?? null, role: s?.role ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
