'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { orgPath } from '@/lib/homeOrg';

interface SiteHeaderProps {
  /**
   * 'public' — three-zone nav: centered links + right actions.
   * 'apply'  — minimal: logo + one utility link. No marketing nav during the flow.
   */
  variant?: 'public' | 'apply';
  sticky?: boolean;
  /**
   * The lender org whose LOS is open, shown as "LOS | <name>" so the
   * borrower sees which company they apply to. Absent = no name (as before).
   */
  orgName?: string;
  /** The org's logo URL (GET /api/org-logo/<slug>), shown before its name; absent/null = name only. */
  orgLogo?: string | null;
  /** The org's base path (lib/homeOrg.ts): '' for the home org, '/<slug>' for another; every link stays in it. */
  basePath?: string;
}

/**
 * "| <logo> <org name>" after the LOS logo. Long names are cut with an ellipsis (mobile); the full name is in
 * the tooltip. No name = nothing (not even the logo).
 */
function OrgName({ name, logo }: { name?: string; logo?: string | null }) {
  const lender = name?.trim();
  if (!lender) return null;
  return (
    <>
      <span className="h-7 w-px shrink-0 bg-line" aria-hidden="true" />
      {logo && (
        // A small same-origin image from /api/org-logo: next/image would add nothing here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" width={28} height={28} data-testid="header-org-logo"
          className="h-7 w-7 shrink-0 rounded object-contain" />
      )}
      <span className="min-w-0 truncate text-sm font-semibold text-body sm:text-base" title={lender} data-testid="header-org-name">
        {lender}
      </span>
    </>
  );
}

export default function SiteHeader({ variant = 'public', sticky = true, orgName, orgLogo, basePath = '' }: SiteHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const pathname = usePathname() ?? '';

  const positionClass = sticky ? 'sticky top-0 z-50' : 'relative';

  const home = orgPath(basePath, '/');
  const applyHref = orgPath(basePath, '/apply');
  const emiHref = orgPath(basePath, '/emi-calculator');
  const navLinks = [
    { label: 'Home', href: home },
    { label: 'EMI Calculator', href: emiHref },
  ];

  const isActive = (href: string) =>
    href === home ? pathname === home : pathname.startsWith(href);

  // ── Apply variant — minimal strip, no marketing nav ─────────────────────────
  if (variant === 'apply') {
    return (
      <header className={`bg-card/95 backdrop-blur-sm border-b border-line shadow-card ${positionClass}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link href={home} aria-label="LOS home" className="shrink-0">
              <Logo showVersion />
            </Link>
            <OrgName name={orgName} logo={orgLogo} />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={emiHref}
              className="shrink-0 rounded-cu-sm px-2 py-1 text-sm font-medium text-muted hover:text-foreground transition-colors"
            >
              EMI Calculator
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>
    );
  }

  // ── Public variant — three-zone desktop layout ───────────────────────────────
  return (
    <header className={`bg-card/95 backdrop-blur-sm border-b border-line shadow-card ${positionClass}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center h-16">

          {/* Left zone — logo, flex-1 keeps center nav truly centered */}
          <div className="flex-1 min-w-0 flex items-center gap-3">
            <Link href={home} aria-label="LOS home" className="shrink-0">
              <Logo showVersion />
            </Link>
            <OrgName name={orgName} logo={orgLogo} />
          </div>

          {/* Center zone — primary navigation, desktop only */}
          <nav
            className="hidden md:flex items-center gap-1"
            aria-label="Main navigation"
          >
            {navLinks.map(({ label, href }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex h-9 items-center text-sm font-medium px-4 rounded-cu-sm transition-colors ${
                    active
                      ? 'text-accent bg-accent-soft'
                      : 'text-muted hover:text-foreground hover:bg-subtle'
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Right zone — actions on desktop, hamburger on mobile */}
          <div className="shrink-0 md:flex-1 flex items-center justify-end">
            {/* Desktop actions */}
            <div className="hidden md:flex items-center gap-3">
              <ThemeToggle />
              <Link
                href={applyHref}
                className="inline-flex h-10 items-center justify-center bg-gold text-on-gold hover:bg-gold-hover font-semibold text-sm px-4 rounded-cu-sm shadow-card transition-colors duration-150 active:scale-[0.98]"
              >
                Apply Now
              </Link>
            </div>

            {/* Mobile hamburger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden inline-flex h-9 w-9 items-center justify-center text-muted hover:text-foreground hover:bg-subtle rounded-cu transition-colors"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-menu"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            >
              {mobileMenuOpen
                ? <X className="w-5 h-5" aria-hidden="true" />
                : <Menu className="w-5 h-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Mobile menu panel */}
        {mobileMenuOpen && (
          <nav
            id="mobile-menu"
            className="md:hidden border-t border-line py-3"
            aria-label="Mobile navigation"
          >
            {/* Nav links */}
            <div className="space-y-0.5 mb-3">
              {navLinks.map(({ label, href }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileMenuOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center justify-between w-full h-10 px-3 rounded-cu-sm text-sm font-medium transition-colors ${
                      active
                        ? 'text-accent bg-accent-soft'
                        : 'text-body hover:text-foreground hover:bg-subtle'
                    }`}
                  >
                    {label}
                    {active && (
                      <span className="w-1.5 h-1.5 rounded-full bg-accent flex-shrink-0" aria-hidden="true" />
                    )}
                  </Link>
                );
              })}
            </div>

            {/* Light / Dark */}
            <div className="border-t border-line py-2">
              <ThemeToggle variant="row" />
            </div>

            {/* Primary CTA */}
            <div className="border-t border-line pt-3">
              <Link
                href={applyHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center w-full h-11 px-4 bg-gold text-on-gold rounded-cu-sm font-semibold text-sm hover:bg-gold-hover transition-colors"
              >
                Apply for Loan
              </Link>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
