import { NextResponse, type NextRequest } from 'next/server';
import { authorizeUrl } from '@/lib/suite/client';
import { requireSuite } from '@/lib/suite/http';
import { newState, STATE_COOKIE, STATE_PATH, STATE_TTL_S } from '@/lib/suite/sessions';
import { suiteReady } from '@/lib/suite/store';

export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/sso/start[?org=<suite org id>] -- staff sign-in (suite mode only): to the suite's /sso/authorize.
 * The suite's launcher opens LOS here. The state is kept server-side (one use, 10 min) and in the sso_state cookie.
 */
export async function GET(request: NextRequest) {
  const gate = requireSuite();
  if (!gate.ok) return gate.response;
  if (!(await suiteReady())) return NextResponse.json({ error: 'LOS is not ready for suite sign-in yet (database step pending).' }, { status: 503 });
  const org = request.nextUrl.searchParams.get('org');
  const state = await newState();
  const res = NextResponse.redirect(authorizeUrl(state, org && /^\d{1,12}$/.test(org) ? org : null), 302);
  res.cookies.set(STATE_COOKIE, state, { path: STATE_PATH, maxAge: STATE_TTL_S, httpOnly: true, sameSite: 'lax', secure: gate.value.secureCookies });
  return res;
}
