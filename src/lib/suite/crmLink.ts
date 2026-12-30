/**
 * LOS -> Lender CRM in suite mode: the app-to-app link the suite allows only inside ONE suite org, and only when that
 * org has both LOS and Lender CRM.
 *
 * For each push LOS asks the suite for a service token (POST /suite/tokens {audience: "lendercrm", org_id}, signed with
 * LOS's app secret; correm-platform identity service). The suite refuses (403) unless the org uses both `los` and
 * `lendercrm`, and the token is bound to that org for 5 minutes. LOS sends it as `Authorization: Suite <token>` (plus
 * `x-suite-org`) next to the existing CRM intake key and HMAC body signature. Lender CRM checks the token with its own
 * suite secret and files the lead ONLY in the org the token names. Audience is always `lendercrm`, never the suite's
 * sales `crm` app.
 *
 * Standalone (suite mode off): no token, the push works exactly as before.
 * Refused or unreachable: the push is recorded as failed and retryable (the org may add Lender CRM later); the
 * application stays in LOS.
 */
import dbConnect from '@/lib/mongodb';
import Org from '@/models/Org';
import { suiteEnabled } from './config';
import { serviceToken, SuiteError } from './client';

export const LENDER_CRM_APP_ID = 'lendercrm';
const TOKEN_REUSE_MS = 4 * 60_000; // the suite's tokens live 5 minutes

export type CrmLink = { ok: true; headers: Record<string, string> } | { ok: false; retryable: boolean; error: string };

const cache = new Map<number, { token: string; until: number }>();
export const clearCrmLinkCache = () => cache.clear();

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Never throws. */
export async function crmLinkFor(orgUid: string, { now = Date.now(), fetchImpl }: { now?: number; fetchImpl?: FetchLike } = {}): Promise<CrmLink> {
  if (!suiteEnabled()) return { ok: true, headers: {} };
  let org: { suiteOrgId?: number; suiteDeletedAt?: Date } | null;
  try {
    await dbConnect();
    org = await Org.findById(orgUid, { suiteOrgId: 1, suiteDeletedAt: 1 }).lean();
  } catch {
    return { ok: false, retryable: true, error: 'LOS could not read the org for the LOS Admin Login link' };
  }
  if (!org?.suiteOrgId) return { ok: false, retryable: true, error: 'Suite: this LOS org is not linked to a Correm Suite organisation yet' };
  if (org.suiteDeletedAt) return { ok: false, retryable: false, error: "Suite: this organisation's LOS data was deleted" };
  const suiteOrgId = org.suiteOrgId;
  let hit = cache.get(suiteOrgId);
  if (!hit || hit.until <= now) {
    try {
      const token = await serviceToken(LENDER_CRM_APP_ID, suiteOrgId, fetchImpl);
      if (typeof token !== 'string' || !token) return { ok: false, retryable: true, error: 'Suite: no token in the answer' };
      hit = { token, until: now + TOKEN_REUSE_MS };
      cache.set(suiteOrgId, hit);
    } catch (e) {
      const status = e instanceof SuiteError ? e.status : 502;
      if (status === 400 || status === 403) {
        return { ok: false, retryable: true, error: `Suite refused the LOS Admin Login link for this organisation (HTTP ${status}): it needs both LOS and LOS Admin Login` };
      }
      return { ok: false, retryable: true, error: `Suite unreachable for the LOS Admin Login link (HTTP ${status})` };
    }
  }
  return { ok: true, headers: { authorization: `Suite ${hit.token}`, 'x-suite-org': String(suiteOrgId) } };
}
