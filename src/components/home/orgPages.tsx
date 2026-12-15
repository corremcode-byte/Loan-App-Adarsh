import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import OrgLinkInactive from '@/components/apply/OrgLinkInactive';
import { isOrgSlug, publicOrgPage, type OrgInfo } from '@/lib/orgs';

/**
 * The home org's name and logo for the pages without a slug (/ and /emi-calculator).
 * Those pages are the site itself: they always render, just without a name
 * (and logo) when the home org is not open or its record can not be read.
 */
export async function homeOrgBrand(): Promise<{ orgName?: string; orgLogo?: string | null }> {
  try {
    const page = await publicOrgPage();
    return page.state === 'open' ? { orgName: page.org.name, orgLogo: page.org.logoUrl } : {};
  } catch (err) {
    console.error('[los] home org name not available:', err instanceof Error ? err.message : err);
    return {};
  }
}

/**
 * An org's page under /<slug>: unknown slug = 404, disabled or LOS off = the
 * generic "not active" page (no name, no form), else `render(org, basePath)`.
 */
export async function renderOrgPage(rawSlug: string, render: (org: OrgInfo, basePath: string) => ReactNode) {
  const slug = rawSlug.toLowerCase();
  if (!isOrgSlug(slug)) notFound();
  const page = await publicOrgPage(slug);
  if (page.state === 'not-found') notFound();
  if (page.state === 'inactive') return <OrgLinkInactive />;
  return render(page.org, `/${page.org.slug}`);
}

/**
 * The tab title of a page under /<slug>: "<title> - LOS" (root template), but
 * just "LOS" when the slug names no org (the page then shows the 404), so an
 * unknown link never reads like a real page.
 */
export async function orgPageMetadata(rawSlug: string, title: string): Promise<Metadata> {
  const slug = rawSlug.toLowerCase();
  const unknown: Metadata = { title: { absolute: 'LOS' } };
  if (!isOrgSlug(slug)) return unknown;
  try {
    if ((await publicOrgPage(slug)).state === 'not-found') return unknown;
  } catch {
    // Lookup failed: keep the page's own title (the page handles the error itself).
  }
  return { title };
}
