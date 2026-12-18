/**
 * Staff sessions in suite mode: a random token in the __Host-sid cookie (sid over plain HTTP), its sha256 as the
 * MongoDB _id (suite_sessions). LOS has no users table: the session carries the suite person, the suite org, the LOS
 * org (orgUid) and the role. Suite events end sessions per person, per org, or per person in an org.
 */
import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { suiteConfig } from './config';
import { db, SESSIONS, SSO_STATES } from './store';

export const HOST_COOKIE = '__Host-sid';
export const COOKIE = 'sid';
export const STATE_COOKIE = 'sso_state';
export const STATE_PATH = '/api/auth/sso';
export const STATE_TTL_S = 600;

export interface StaffSession {
  suiteUserId: number;
  suiteOrgId: number;
  orgUid: string;
  role: 'admin' | 'member';
  name: string;
  email: string;
  orgName: string;
  support: boolean;
}

interface SessionDoc extends StaffSession { _id: string; createdAt: Date; expiresAt: Date }

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const ttlMs = () => (suiteConfig()?.sessionHours ?? 12) * 3600_000;

export async function createSession(s: StaffSession): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  await (await db()).collection<SessionDoc>(SESSIONS).insertOne({ _id: hash(token), ...s, createdAt: now, expiresAt: new Date(now.getTime() + ttlMs()) });
  return token;
}

type CookieJar = { get(name: string): { value: string } | undefined };

/** The session token from the request's cookies (plain `sid` only when cookies are not secure). */
export function tokenFromCookies(jar: CookieJar): string | null {
  const secure = suiteConfig()?.secureCookies ?? true;
  const t = jar.get(HOST_COOKIE)?.value || (secure ? undefined : jar.get(COOKIE)?.value);
  return t && t.length <= 200 ? t : null;
}

export const tokenOf = (request: NextRequest): string | null => tokenFromCookies(request.cookies);

/** The signed-in staff member, or null (also when the store is unreachable: a 401, never a 500 with internals). */
export async function loadSession(request: NextRequest): Promise<StaffSession | null> {
  return loadSessionByToken(tokenOf(request));
}

/** Same, from the cookie's value (server components read it with next/headers). */
export async function loadSessionByToken(token: string | null | undefined): Promise<StaffSession | null> {
  if (!token || token.length > 200) return null;
  try {
    const d = await (await db()).collection<SessionDoc>(SESSIONS).findOne({ _id: hash(token), expiresAt: { $gt: new Date() } });
    if (!d) return null;
    const { suiteUserId, suiteOrgId, orgUid, role, name, email, orgName, support } = d;
    return { suiteUserId, suiteOrgId, orgUid, role, name, email, orgName, support };
  } catch (e) {
    console.error('[suite] session store unavailable:', e instanceof Error ? e.name : 'error');
    return null;
  }
}

export async function endSession(request: NextRequest): Promise<void> {
  const token = tokenOf(request);
  if (token) await (await db()).collection<SessionDoc>(SESSIONS).deleteOne({ _id: hash(token) });
}

const drop = async (filter: Record<string, unknown>) => (await (await db()).collection<SessionDoc>(SESSIONS).deleteMany(filter)).deletedCount;
export const endForUser = (suiteUserId: number) => drop({ suiteUserId });
export const endForOrg = (suiteOrgId: number) => drop({ suiteOrgId });
export const endForUserInOrg = (suiteOrgId: number, suiteUserId: number) => drop({ suiteOrgId, suiteUserId });
export const countForOrg = async (suiteOrgId: number) => (await db()).collection<SessionDoc>(SESSIONS).countDocuments({ suiteOrgId, expiresAt: { $gt: new Date() } });

export function setSessionCookie(res: NextResponse, token: string): void {
  const secure = suiteConfig()?.secureCookies ?? true;
  const maxAge = Math.floor(ttlMs() / 1000);
  if (secure) {
    res.cookies.set(HOST_COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'lax', maxAge });
    res.cookies.set(COOKIE, '', { path: '/', maxAge: 0 });
  } else {
    res.cookies.set(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge });
  }
}

export function clearSessionCookies(res: NextResponse): void {
  res.cookies.set(HOST_COOKIE, '', { path: '/', secure: true, httpOnly: true, sameSite: 'lax', maxAge: 0 });
  res.cookies.set(COOKIE, '', { path: '/', maxAge: 0 });
}

// ── SSO state (login-CSRF): server-side, one use, 10 minutes, AND the browser's sso_state cookie ──
export async function newState(): Promise<string> {
  const state = crypto.randomBytes(18).toString('base64url');
  await (await db()).collection<{ _id: string; expiresAt: Date }>(SSO_STATES).insertOne({ _id: state, expiresAt: new Date(Date.now() + STATE_TTL_S * 1000) });
  return state;
}

export async function takeState(state: string): Promise<boolean> {
  if (!state || state.length > 100) return false;
  const r = await (await db()).collection<{ _id: string; expiresAt: Date }>(SSO_STATES).findOneAndDelete({ _id: state });
  return !!r && r.expiresAt > new Date();
}
