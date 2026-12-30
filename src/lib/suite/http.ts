/**
 * Small helpers for the suite routes (app/api/auth/*, app/api/suite/*, app/api/public/suite/*). Every one of them
 * answers 404 while suite mode is off, so standalone LOS looks exactly as before.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { suiteConfig, type SuiteConfig } from './config';
import { verifySuiteCall } from './signing';
import { loadSession, type StaffSession } from './sessions';

export const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export type Gate<T> = { ok: true; value: T } | { ok: false; response: NextResponse };

export function requireSuite(): Gate<SuiteConfig> {
  const c = suiteConfig();
  return c ? { ok: true, value: c } : { ok: false, response: notFound() };
}

/** The exact path the suite signed: path plus query string. */
export const signedPath = (request: Request): string => {
  const u = new URL(request.url);
  return u.pathname + u.search;
};

/** A signed call from the suite: its raw body, or 401. */
export async function requireSuiteSignature(request: Request): Promise<Gate<Buffer>> {
  const c = suiteConfig();
  if (!c) return { ok: false, response: notFound() };
  const body = Buffer.from(await request.arrayBuffer());
  if (!verifySuiteCall(c.secret, request.headers.get('x-suite-signature'), request.method, signedPath(request), body)) {
    return { ok: false, response: NextResponse.json({ error: 'Bad signature' }, { status: 401 }) };
  }
  return { ok: true, value: body };
}

/**
 * A signed-in staff member of the request's own org. `write`: a state-changing call must also carry
 * X-App-Request: 1 (a cross-site form cannot send it). `admin`: org admins only.
 */
export async function requireStaff(request: NextRequest, o: { write?: boolean; admin?: boolean } = {}): Promise<Gate<StaffSession>> {
  if (!suiteConfig()) return { ok: false, response: notFound() };
  if (o.write && request.headers.get('x-app-request') !== '1') {
    return { ok: false, response: NextResponse.json({ error: 'Missing X-App-Request header' }, { status: 403 }) };
  }
  const s = await loadSession(request);
  if (!s) return { ok: false, response: NextResponse.json({ error: 'Please sign in' }, { status: 401 }) };
  if (o.admin && s.role !== 'admin') return { ok: false, response: NextResponse.json({ error: 'Only an organisation admin can do this' }, { status: 403 }) };
  return { ok: true, value: s };
}
