import type { Metadata } from "next";
import { connection } from 'next/server';
import HomeContent from '@/components/home/HomeContent';
import { orgPageMetadata, renderOrgPage } from '@/components/home/orgPages';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return orgPageMetadata((await params).slug, "Home");
}

/**
 * los.../<slug> : the org's LOS home page, the link that is shared ("Apply"
 * opens /<slug>/apply). The home org's slug never gets here (src/proxy.ts sends
 * /<home slug> to / with a 301).
 */
export default async function OrgHomePage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  return renderOrgPage(slug, (org, basePath) => <HomeContent orgName={org.name} orgLogo={org.logoUrl} basePath={basePath} />);
}
