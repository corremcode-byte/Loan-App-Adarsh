import type { Metadata } from "next";
import { connection } from 'next/server';
import HomeContent from '@/components/home/HomeContent';
import { homeOrgBrand } from '@/components/home/orgPages';

export const metadata: Metadata = { title: { absolute: "Home - LOS" } };

/** los.../ : the home org's LOS home page (its name in the header). */
export default async function HomePage() {
  await connection(); // the org's name is read per request, never at build time
  return <HomeContent {...await homeOrgBrand()} />;
}
