import type { Metadata } from "next";
import { connection } from 'next/server';
import EmiCalculatorContent from '@/components/home/EmiCalculatorContent';
import { orgPageMetadata, renderOrgPage } from '@/components/home/orgPages';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return orgPageMetadata((await params).slug, "EMI Calculator");
}

/** los.../<slug>/emi-calculator : the org's EMI calculator; its "Apply" stays in the org (/<slug>/apply). */
export default async function OrgEmiCalculatorPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  return renderOrgPage(slug, (org, basePath) => <EmiCalculatorContent orgName={org.name} orgLogo={org.logoUrl} basePath={basePath} />);
}
