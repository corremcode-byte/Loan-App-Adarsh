import type { Metadata } from "next";
import ApplyPageForOrg from '@/components/apply/ApplyPageForOrg';
import { orgPageMetadata } from '@/components/home/orgPages';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return orgPageMetadata((await params).slug, "Apply");
}

/** /<slug>/apply: an org's apply form, opened from its LOS home page /<slug> (the link that is shared). */
export default async function OrgApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ApplyPageForOrg slug={slug} />;
}
