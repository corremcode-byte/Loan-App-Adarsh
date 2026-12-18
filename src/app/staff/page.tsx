import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import StaffHome from '@/components/staff/StaffHome';
import SuiteTopBar from '@/components/staff/SuiteTopBar';
import { suiteConfig } from '@/lib/suite/config';
import { loadSessionByToken, tokenFromCookies } from '@/lib/suite/sessions';

export const metadata: Metadata = { title: 'LOS | Staff', robots: { index: false, follow: false } };

/**
 * /staff -- the lender staff page (suite mode only; 404 otherwise). Signed out: a button to sign in through the
 * Correm Suite. Signed in: the org's public LOS link and, for org admins, its settings (link name, link on/off) that
 * the Correm Console used to manage. Borrowers never come here.
 */
export default async function StaffPage() {
  await connection();
  const cfg = suiteConfig();
  if (!cfg) notFound();
  const session = await loadSessionByToken(tokenFromCookies(await cookies()));
  if (session) {
    return (
      <>
        <SuiteTopBar name={session.name} orgName={session.orgName} suiteUrl={cfg.url} />
        <main className="mx-auto max-w-2xl px-4 py-8">
          <h1 className="mb-1 text-2xl font-semibold">LOS settings</h1>
          <p className="mb-6 text-sm opacity-75">{session.role === 'admin' ? 'You are an admin of this organisation.' : 'Only organisation admins can change these settings.'}</p>
          <StaffHome isAdmin={session.role === 'admin'} />
        </main>
      </>
    );
  }
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <div className="space-y-4 text-center">
          <h1 className="text-2xl font-semibold">LOS for lender staff</h1>
          <p>Sign in with your Correm Suite account. Borrowers apply through their lender&apos;s public link instead.</p>
          {/* A full-page navigation to an API redirect (to the suite), not a page: <Link> would prefetch it. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="inline-block rounded-md bg-[var(--cu-blue,#223265)] px-4 py-2 font-medium text-white" href="/api/auth/sso/start">
            Sign in with Correm Suite
          </a>
      </div>
    </main>
  );
}
