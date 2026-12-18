import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import StaffHome from '@/components/staff/StaffHome';
import SuiteTopBar from '@/components/staff/SuiteTopBar';
import { StatusBadge } from '@/components/staff/StaffUi';
import { suiteConfig } from '@/lib/suite/config';
import { loadSessionByToken, tokenFromCookies } from '@/lib/suite/sessions';

export const metadata: Metadata = { title: 'LOS | Staff', robots: { index: false, follow: false } };

/**
 * /staff -- the lender staff page (suite mode only; 404 otherwise). Signed out: a button to sign in through the
 * Correm Suite. Signed in: the org's LOS settings (components/staff/StaffHome.tsx): public link + QR code, link on/off
 * and link name (admins), company logo (admins), what borrowers see, organisation info, where applications go, help.
 * Borrowers never come here.
 */
export default async function StaffPage() {
  await connection();
  const cfg = suiteConfig();
  if (!cfg) notFound();
  const session = await loadSessionByToken(tokenFromCookies(await cookies()));
  if (session) {
    const isAdmin = session.role === 'admin';
    return (
      <>
        <SuiteTopBar name={session.name} orgName={session.orgName} suiteUrl={cfg.url} />
        <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:pt-8">
          <header className="mb-6">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-foreground sm:text-2xl">LOS settings</h1>
              {isAdmin ? <StatusBadge tone="info">Admin</StatusBadge> : <StatusBadge tone="neutral">View only</StatusBadge>}
            </div>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Manage your loan application link and your branding here. Share the link or QR code with borrowers so they can apply online.
            </p>
          </header>
          <StaffHome isAdmin={isAdmin} orgName={session.orgName} personName={session.name} suiteUrl={cfg.url} />
        </main>
      </>
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-cu border border-line bg-card p-8 text-center shadow-card">
        <h1 className="text-xl font-semibold text-foreground">LOS for lender staff</h1>
        <p className="mt-2 text-sm text-muted">Sign in with your Correm Suite account to manage your loan application link and branding.</p>
        {/* A full-page navigation to an API redirect (to the suite), not a page: <Link> would prefetch it. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="mt-6 inline-flex h-10 items-center justify-center rounded-cu-sm bg-brand px-4 text-sm font-semibold text-white shadow-card hover:bg-brand-hover" href="/api/auth/sso/start">
          Sign in with Correm Suite
        </a>
        <p className="mt-4 text-xs text-muted">Are you a borrower? Please use the application link your lender shared with you.</p>
      </div>
    </main>
  );
}
