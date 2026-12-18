/**
 * The suite's HTTP API as LOS uses it (same calls as correm-platform backend/shared/suite/suiteClient.ts):
 * the sign-in redirect, the one-time code exchange, the launcher (app switcher) and, later, service tokens for the
 * same-org LOS -> Lender CRM call.
 */
import { suiteConfig, type SuiteConfig } from './config';
import { signAppCall } from './signing';

export class SuiteError extends Error {
  /** < 500: the suite refused (shown on the suite's no-access page). */
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface SuiteIdentity {
  userId: number;
  email: string;
  name: string;
  orgId: number;
  orgName: string;
  /** The person's role in LOS (their seat): admin | member. */
  role: string;
  /** owner | admin | member; null for operator support access. */
  orgRole: string | null;
  support: boolean;
}

/** LOS org admin: the app seat's admin, or an owner/admin of the suite organisation. */
export const isAdmin = (who: { role: string; orgRole: string | null }): boolean =>
  who.role === 'admin' || who.orgRole === 'owner' || who.orgRole === 'admin';

const need = (): SuiteConfig => {
  const c = suiteConfig();
  if (!c) throw new SuiteError('Suite mode is off', 404);
  return c;
};

export const callbackUrl = (c: SuiteConfig = need()): string => `${c.publicUrl}/api/auth/sso/callback`;

export function authorizeUrl(state: string, org?: string | null, c: SuiteConfig = need()): string {
  const q = new URLSearchParams({ app: c.appId, redirect_uri: callbackUrl(c), state, ...(org ? { org } : {}) });
  return `${c.url}/sso/authorize?${q}`;
}

export const noAccessUrl = (reason: string, c: SuiteConfig = need()): string =>
  `${c.url}/no-access?${new URLSearchParams({ app: 'LOS', reason })}`;

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

async function call<T>(method: string, path: string, body?: unknown, fetchImpl: FetchLike = fetch): Promise<T> {
  const c = need();
  const text = body === undefined ? '' : JSON.stringify(body);
  let res: Response;
  try {
    res = await fetchImpl(c.url + path, {
      method,
      body: text || undefined,
      signal: AbortSignal.timeout(15_000),
      headers: { 'x-suite-app': signAppCall(c.secret, c.appId, method, path, text), ...(text ? { 'content-type': 'application/json' } : {}) },
    });
  } catch (e) {
    throw new SuiteError(`The suite could not be reached (${e instanceof Error ? e.name : 'error'})`, 502);
  }
  const raw = await res.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : `Suite ${method} ${path} failed (${res.status})`;
    throw new SuiteError(msg, res.status);
  }
  return data as T;
}

/** One-time code -> who signed in, for which organisation, with which role in LOS. */
export async function exchange(code: string, fetchImpl?: FetchLike): Promise<SuiteIdentity> {
  const d = await call<Record<string, unknown>>('POST', '/suite/sso/token', { code, redirect_uri: callbackUrl() }, fetchImpl);
  const user = (d?.user ?? {}) as Record<string, unknown>;
  const org = (d?.org ?? {}) as Record<string, unknown>;
  const userId = Number(user.id), orgId = Number(org.id);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(orgId) || orgId <= 0) {
    throw new SuiteError("The suite's sign-in answer was not understood", 502);
  }
  return {
    userId, orgId,
    email: String(user.email ?? '').trim(),
    name: String(user.name ?? '').trim(),
    orgName: String(org.name ?? '').trim(),
    role: d.role === 'admin' ? 'admin' : 'member',
    orgRole: typeof d.org_role === 'string' ? d.org_role : null,
    support: d.support === true,
  };
}

export const launcher = (userId: number, orgId: number, fetchImpl?: FetchLike) =>
  call<unknown[]>('GET', `/suite/directory/launcher?user=${userId}&org=${orgId}`, undefined, fetchImpl);

/**
 * A five-minute token for calling another app for ONE suite org (`Authorization: Suite <token>`). The suite issues it
 * only when that org uses both LOS and the audience app (identity service POST /suite/tokens checks tenancy of both),
 * so the LOS -> Lender CRM lead push can never cross orgs. Phase 2 wires this into the CRM push.
 */
export const serviceToken = (audience: string, orgId: number, fetchImpl?: FetchLike) =>
  call<{ token: string }>('POST', '/suite/tokens', { audience, org_id: orgId }, fetchImpl).then((r) => r.token);
