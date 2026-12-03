import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import ApplyWizard from '@/components/apply/ApplyWizard';
import ApplyUnavailable from '@/components/apply/ApplyUnavailable';
import { defaultOrgSlug, findOrgBySlug, takesApplications } from '@/lib/orgs';

/**
 * Multi-org (P5): the apply page of one org. `slug` absent = the default org
 * (/apply). Unknown org: 404. Disabled or LOS off: "applications are closed".
 */
export default async function ApplyPageForOrg({ slug }: { slug?: string }) {
  await connection(); // the org's state is read per request, never at build time
  const org = await findOrgBySlug((slug ?? defaultOrgSlug()).toLowerCase());
  if (!org) notFound();
  if (!takesApplications(org)) return <ApplyUnavailable orgName={org.name} />;
  return <ApplyWizard orgSlug={slug ? org.slug : undefined} />;
}
