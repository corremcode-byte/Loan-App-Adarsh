/**
 * The home org and the public paths of an org's LOS pages. No database here,
 * so the proxy (src/proxy.ts) can use it too.
 *
 * - The home org (the one that runs LOS, Correm) has no slug in its links:
 *   los.../ , los.../apply , los.../emi-calculator.
 * - Every other org's link is los.../<slug>: its LOS home page, with the form
 *   at /<slug>/apply and the EMI calculator at /<slug>/emi-calculator.
 * - /<home slug>/... is sent to the same page without the slug (301).
 *
 * HOME_ORG_SLUG names the home org; when unset, the older DEFAULT_ORG_SLUG,
 * then "correm". Nothing has to be set on a server.
 */
export const homeOrgSlug = (env: Record<string, string | undefined> = process.env): string =>
  (env.HOME_ORG_SLUG || env.DEFAULT_ORG_SLUG || 'correm').trim().toLowerCase();

/** The base path of an org's pages: '' for the home org, '/<slug>' for any other. */
export const orgBasePath = (slug: string | undefined, home: string = homeOrgSlug()): string => {
  const s = (slug ?? '').trim().toLowerCase();
  return !s || s === home ? '' : `/${s}`;
};

/** A page of an org: orgPath('', '/apply') = '/apply', orgPath('/acme', '/apply') = '/acme/apply', orgPath('', '/') = '/'. */
export const orgPath = (basePath: string, page: '/' | '/apply' | '/emi-calculator' | '/thank-you'): string =>
  page === '/' ? basePath || '/' : `${basePath}${page}`;

/**
 * Where a /<home slug>/... path belongs (the same page without the slug), or
 * null when the path is not under the home org's slug.
 *   /correm -> /   /correm/apply -> /apply   /correm/emi-calculator -> /emi-calculator
 */
export function homeSlugRedirect(pathname: string, home: string = homeOrgSlug()): string | null {
  const m = /^\/([^/]+)(\/.*)?$/.exec(pathname);
  if (!m || m[1].toLowerCase() !== home) return null;
  const rest = (m[2] ?? '').replace(/\/+$/, '');
  return rest || '/';
}
