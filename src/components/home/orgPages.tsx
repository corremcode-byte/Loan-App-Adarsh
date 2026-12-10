import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import OrgLinkInactive from '@/components/apply/OrgLinkInactive';
import { isOrgSlug, publicOrgPage, type OrgInfo } from '@/lib/orgs';

/**
 * The home org's name for the pages without a slug (/ and /emi-calculator).
 * Those pages are the site itself: they always render, just without a name
 * when the home org is not open or its record can not be read.
 */
export async function homeOrgName(): Promise<string | undefined> {
  try {
    const page = await publicOrgPage();
    return page.state === 'open' ? page.org.name : undefined;
  } catch (err) {
    console.error('[los] home org name not available:', err instanceof Error ? err.message : err);
    return undefined;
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
