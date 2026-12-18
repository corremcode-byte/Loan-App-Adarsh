'use client';

import Logo from '@/components/layout/Logo';

/**
 * A small, non-clickable picture of the borrower's page header: the LOS logo, then the company logo and name, the
 * way components/layout/SiteHeader.tsx shows them. `logo` may be a saved logo or one picked but not saved yet.
 */
export function HeaderPreview({ orgName, logo }: { orgName: string; logo: string | null }) {
  return (
    <div className="flex h-14 min-w-0 items-center gap-3 border-b border-line bg-card px-4" data-testid="header-preview">
      <Logo size="sm" />
      <span className="h-7 w-px shrink-0 bg-line" aria-hidden="true" />
      {logo && (
        // A same-origin preview (or a local blob of the picked file): next/image would add nothing here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded object-contain" />
      )}
      <span className="min-w-0 truncate text-sm font-semibold text-body sm:text-base">{orgName}</span>
    </div>
  );
}

/** "What borrowers see": a browser frame with the address, the header and the start of the home page. */
export default function BorrowerPreview({ orgName, logo, link }: { orgName: string; logo: string | null; link: string }) {
  return (
    <figure className="overflow-hidden rounded-cu border border-line-strong bg-page" aria-label="Preview of your public page">
      <div className="flex items-center gap-2 border-b border-line bg-raised px-3 py-2" aria-hidden="true">
        <span className="flex gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-full border border-line bg-card px-3 py-0.5 text-xs text-muted">{link}</span>
      </div>
      <div aria-hidden="true" className="pointer-events-none select-none">
        <HeaderPreview orgName={orgName} logo={logo} />
        <div className="px-4 py-8 text-center">
          <p className="text-lg font-extrabold leading-tight text-foreground sm:text-xl">Get Your Loan Approved</p>
          <p className="mt-1 text-2xl font-extrabold leading-tight text-ink sm:text-3xl">Fast &amp; Easy</p>
          <p className="mx-auto mt-3 max-w-xs text-xs text-muted">Apply for personal or secured loans with our simple online process.</p>
          <span className="mt-4 inline-flex h-9 items-center rounded-cu-sm bg-gold px-4 text-sm font-semibold text-on-gold">Apply for Loan</span>
        </div>
      </div>
      <figcaption className="border-t border-line bg-card px-3 py-2 text-xs text-muted">
        A simple preview. The real page also has the loan types, an EMI calculator and the application form.
      </figcaption>
    </figure>
  );
}
