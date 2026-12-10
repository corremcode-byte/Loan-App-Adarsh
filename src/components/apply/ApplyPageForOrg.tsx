import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import ApplyWizard from '@/components/apply/ApplyWizard';
import ApplyUnavailable from '@/components/apply/ApplyUnavailable';
import { defaultOrgSlug, findOrgBySlug, STORAGE_FULL_MESSAGE, takesApplications } from '@/lib/orgs';

/**
 * Multi-org (P5): the apply page of one org. `slug` absent = the default org
 * (/apply). Unknown org: 404. Disabled or LOS off: "applications are closed".
 */
export default async function ApplyPageForOrg({ slug }: { slug?: string }) {
  await connection(); // the org's state is read per request, never at build time
  const org = await findOrgBySlug((slug ?? defaultOrgSlug()).toLowerCase());
  if (!org) notFound();
  if (!takesApplications(org)) return <ApplyUnavailable orgName={org.name} />;
  // P8: the lender's storage is full; the application needs documents, so it can not be taken now.
  if (org.storage.blocked) return <ApplyUnavailable orgName={org.name} message={STORAGE_FULL_MESSAGE(org.name)} />;
  // Only an org that takes applications gets here, so a disabled org's name is never shown in the header.
  return <ApplyWizard orgSlug={slug ? org.slug : undefined} orgName={org.name} />;
}
