/**
 * Correm Suite mode for LOS (off unless configured: then LOS works exactly as before).
 *
 * On when all of these are set (deploy/setup-env.sh writes them from the platform's connect-suite output):
 *   SUITE_URL         the suite gateway, e.g. https://suite.corremadvisory.com
 *   SUITE_APP_ID      los
 *   SUITE_APP_SECRET  this app's suite secret (at least 32 characters; never printed)
 *   PUBLIC_URL        LOS's own public address, e.g. https://los.corremadvisory.com (the SSO callback goes there)
 * Optional: SECURE_COOKIES (default 1 when PUBLIC_URL is https), SUITE_SESSION_HOURS (default 12).
 *
 * What suite mode changes: lender STAFF sign in through the suite (there was no staff login before), orgs come from the
 * suite (provisioning on sign-in and tenant events) instead of the Correm Console, and the suite can summarise, export,
 * delete and restore an org (signed). The public borrower pages and APIs do not change.
 */
export interface SuiteConfig {
  url: string;
  appId: string;
  secret: string;
  publicUrl: string;
  secureCookies: boolean;
  sessionHours: number;
}

const trimUrl = (v: string | undefined) => (v || '').trim().replace(/\/+$/, '');

export function suiteConfig(env: Record<string, string | undefined> = process.env): SuiteConfig | null {
  const url = trimUrl(env.SUITE_URL);
  const appId = (env.SUITE_APP_ID || '').trim();
  const secret = env.SUITE_APP_SECRET || '';
  const publicUrl = trimUrl(env.PUBLIC_URL);
  if (!url || !appId || secret.length < 32 || !publicUrl) return null;
  if (!/^https?:\/\/[^/]+$/.test(url) || !/^https?:\/\/[^/]+$/.test(publicUrl)) return null;
  const sc = (env.SECURE_COOKIES || '').trim();
  const secureCookies = sc ? sc === '1' || sc.toLowerCase() === 'true' : publicUrl.startsWith('https://');
  const hours = Number(env.SUITE_SESSION_HOURS);
  return { url, appId, secret, publicUrl, secureCookies, sessionHours: Number.isFinite(hours) && hours >= 1 && hours <= 168 ? hours : 12 };
}

export const suiteEnabled = (env: Record<string, string | undefined> = process.env): boolean => suiteConfig(env) !== null;
