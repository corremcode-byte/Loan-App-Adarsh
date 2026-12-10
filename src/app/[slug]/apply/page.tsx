import ApplyPageForOrg from '@/components/apply/ApplyPageForOrg';

/** /<slug>/apply: an org's apply form, opened from its LOS home page /<slug> (the link that is shared). */
export default async function OrgApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ApplyPageForOrg slug={slug} />;
}
