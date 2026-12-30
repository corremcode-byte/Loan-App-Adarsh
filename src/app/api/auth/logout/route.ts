import { NextResponse, type NextRequest } from 'next/server';
import { requireSuite } from '@/lib/suite/http';
import { clearSessionCookies, endSession } from '@/lib/suite/sessions';

/** POST /api/auth/logout -- ends this staff session (suite mode); answers {suite: <suite url>} for the page to go to. */
export async function POST(request: NextRequest) {
  const gate = requireSuite();
  if (!gate.ok) return gate.response;
  if (request.headers.get('x-app-request') !== '1') return NextResponse.json({ error: 'Missing X-App-Request header' }, { status: 403 });
  await endSession(request).catch(() => undefined);
  const res = NextResponse.json({ suite: gate.value.url });
  clearSessionCookies(res);
  return res;
}
