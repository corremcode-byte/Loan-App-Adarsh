import { NextResponse, type NextRequest } from 'next/server';
import { exchange, isAdmin, noAccessUrl, SuiteError } from '@/lib/suite/client';
import { requireSuite } from '@/lib/suite/http';
import { ensureOrg, Refused } from '@/lib/suite/provision';
import { createSession, setSessionCookie, STATE_COOKIE, STATE_PATH, takeState } from '@/lib/suite/sessions';
import { suiteReady } from '@/lib/suite/store';

export const dynamic = 'force-dynamic';

function noAccess(reason: string) {
  const res = NextResponse.redirect(noAccessUrl(reason), 302);
  res.cookies.set(STATE_COOKIE, '', { path: STATE_PATH, maxAge: 0 });
  return res;
}

/**
 * GET /api/auth/sso/callback?code=&state= -- the suite sends the browser back here: the state must be one LOS issued
 * AND the one this browser started with (login CSRF); the code is swapped for the person and org; the suite org is
 * linked to its LOS org (created on first use); a __Host-sid session starts; then to the staff page.
 */
export async function GET(request: NextRequest) {
  const gate = requireSuite();
  if (!gate.ok) return gate.response;
  const code = request.nextUrl.searchParams.get('code') || '';
  const state = request.nextUrl.searchParams.get('state') || '';
  const cookieState = request.cookies.get(STATE_COOKIE)?.value;
  if (!(await suiteReady())) return NextResponse.json({ error: 'LOS is not ready for suite sign-in yet (database step pending).' }, { status: 503 });
  if (!state || cookieState !== state || !(await takeState(state))) return noAccess('This sign-in link has expired. Open LOS again from the suite.');
  let who;
  try {
    who = await exchange(code);
  } catch (e) {
    if (e instanceof SuiteError && e.status < 500) return noAccess(e.message);
    console.error('[suite] sign-in: code exchange failed', e instanceof SuiteError ? e.status : 'error');
    return NextResponse.json({ error: 'The suite could not confirm this sign-in. Try again.' }, { status: 502 });
  }
  let orgUid: string;
  try {
    orgUid = await ensureOrg(who.orgId, who.orgName);
  } catch (e) {
    if (e instanceof Refused) return noAccess(e.message);
    throw e;
  }
  const token = await createSession({
    suiteUserId: who.userId, suiteOrgId: who.orgId, orgUid, role: isAdmin(who) ? 'admin' : 'member',
    name: who.name, email: who.email, orgName: who.orgName, support: who.support,
  });
  const res = NextResponse.redirect(`${gate.value.publicUrl}/staff`, 302);
  setSessionCookie(res, token);
  res.cookies.set(STATE_COOKIE, '', { path: STATE_PATH, maxAge: 0 });
  return res;
}
