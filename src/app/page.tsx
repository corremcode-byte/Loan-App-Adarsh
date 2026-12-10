import { connection } from 'next/server';
import HomeContent from '@/components/home/HomeContent';
import { homeOrgName } from '@/components/home/orgPages';

/** los.../ : the home org's LOS home page (its name in the header). */
export default async function HomePage() {
  await connection(); // the org's name is read per request, never at build time
  return <HomeContent orgName={await homeOrgName()} />;
}
