import { notFound, redirect } from 'next/navigation';
import { isOrgSlug } from '@/lib/orgs';

/** /<slug>: an org's link; the apply form is at /<slug>/apply. */
export default async function OrgPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isOrgSlug(slug.toLowerCase())) notFound();
  redirect(`/${slug.toLowerCase()}/apply`);
}
