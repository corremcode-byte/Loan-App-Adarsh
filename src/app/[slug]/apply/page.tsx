import ApplyPageForOrg from '@/components/apply/ApplyPageForOrg';

/** /<slug>/apply: an org's apply link (multi-org P5). */
export default async function OrgApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ApplyPageForOrg slug={slug} />;
}
