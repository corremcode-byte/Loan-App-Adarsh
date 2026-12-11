import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import ApplyWizard from '@/components/apply/ApplyWizard';
import ApplyUnavailable from '@/components/apply/ApplyUnavailable';
import OrgLinkInactive from '@/components/apply/OrgLinkInactive';
import { isOrgSlug, publicOrgPage, STORAGE_FULL_MESSAGE } from '@/lib/orgs';
import { orgBasePath } from '@/lib/homeOrg';

/**
 * Multi-org (P5): the apply form of one org. `slug` absent = the home org
 * (/apply). Unknown org: 404. Disabled or LOS off: the generic "not active"
 * page (neither the org's name nor a form).
 */
export default async function ApplyPageForOrg({ slug }: { slug?: string }) {
  await connection(); // the org's state is read per request, never at build time
  if (slug !== undefined && !isOrgSlug(slug.toLowerCase())) notFound();
  const page = await publicOrgPage(slug?.toLowerCase());
  if (page.state === 'not-found') notFound();
  if (page.state === 'inactive') return <OrgLinkInactive />;
  const { org } = page;
  // P8: the lender's storage is full; the application needs documents, so it can not be taken now.
  if (org.storage.blocked) return <ApplyUnavailable orgName={org.name} message={STORAGE_FULL_MESSAGE(org.name)} />;
  return (
    <ApplyWizard
      orgSlug={slug ? org.slug : undefined}
      orgName={org.name}
      orgLogo={org.logoUrl}
      basePath={slug ? orgBasePath(org.slug) : ''}
    />
  );
}
