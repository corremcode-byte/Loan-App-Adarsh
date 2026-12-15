'use client';

import React from 'react';
import { Calculator, CheckCircle2, IndianRupee, ShieldCheck, Zap } from 'lucide-react';
import Button from '@/components/ui/Button';
import SiteHeader from '@/components/layout/SiteHeader';
import SiteFooter from '@/components/layout/SiteFooter';
import { orgPath } from '@/lib/homeOrg';

/**
 * The LOS home page: the home org's at /, any other org's at /<slug> (app/[slug]/page.tsx).
 * `orgName` shows in the header; `basePath` keeps every link in that org's LOS.
 */
export default function HomeContent({ orgName, orgLogo, basePath = '' }: { orgName?: string; orgLogo?: string | null; basePath?: string }) {
  const applyHref = orgPath(basePath, '/apply');
  return (
    <div
      className="min-h-screen bg-page"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 120% 45% at 50% 0%, color-mix(in srgb, var(--cu-brand) 5%, transparent) 0%, transparent 70%)',
      }}
    >
      <SiteHeader sticky orgName={orgName} orgLogo={orgLogo} basePath={basePath} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* ── Hero ─────────────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden pt-24 sm:pt-32 md:pt-36 pb-28 sm:pb-36 text-center">
          {/* Gold glow — right side warmth, toned down */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-10 -right-16 sm:right-0 w-60 h-60 rounded-full blur-3xl"
            style={{ background: 'color-mix(in srgb, var(--cu-yellow) 7%, transparent)' }}
          />
          {/* Navy echo — bottom left, toned down */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-8 -left-16 w-48 h-48 rounded-full blur-3xl"
            style={{ background: 'color-mix(in srgb, var(--cu-brand) 3%, transparent)' }}
          />

          {/* Badge */}
          <div className="relative inline-flex items-center gap-2 bg-accent-soft text-ink text-xs font-semibold px-3.5 py-1.5 rounded-full mb-8 tracking-widest uppercase">
            <span className="w-1.5 h-1.5 bg-gold rounded-full" aria-hidden="true" />
            Fast &amp; Trusted Loan Processing
          </div>

          {/* Two-line heading — scaled down slightly for desktop */}
          <h1 className="relative mb-7 px-2">
            <span className="block text-2xl sm:text-3xl md:text-[2.5rem] font-extrabold text-foreground leading-tight tracking-tight">
              Get Your Loan Approved
            </span>
            <span className="relative mt-2 inline-block">
              <span className="text-4xl sm:text-5xl md:text-[3.25rem] font-extrabold text-ink tracking-tight leading-none">
                Fast &amp; Easy
              </span>
              <span
                aria-hidden="true"
                className="absolute -bottom-2.5 left-0 right-0 h-1 bg-gold rounded-full"
              />
            </span>
          </h1>

          <p className="relative text-base text-muted max-w-[33rem] mx-auto mb-10 px-4 leading-loose">
            Apply for personal or secured loans with our simple online process.
            Get instant eligibility check and competitive interest rates.
          </p>

          <div className="relative flex justify-center px-4">
            <Button
              href={applyHref}
              variant="gold"
              size="lg"
            >
              Apply for Loan
            </Button>
          </div>
        </section>

        {/* ── Features ─────────────────────────────────────────────────────── */}
        <section className="pb-16 sm:pb-20" aria-label="Key features">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              {
                icon: Zap,
                title: 'Quick Processing',
                desc: 'Instant eligibility check and fast loan approval from start to finish.',
                topBorderColor: 'var(--cu-blue)',
                iconBg: 'bg-accent-soft',
                iconColor: 'text-ink',
              },
              {
                icon: ShieldCheck,
                title: 'Secured & Unsecured',
                desc: 'Choose from secured loans with collateral or flexible personal loans.',
                topBorderColor: 'var(--cu-yellow)',
                iconBg: 'bg-gold-soft',
                iconColor: 'text-warning-text',
              },
              {
                icon: Calculator,
                title: 'EMI Calculator',
                desc: 'Plan your finances before you apply with our built-in EMI tool.',
                topBorderColor: 'var(--cu-success)',
                iconBg: 'bg-success-bg',
                iconColor: 'text-success-text',
              },
            ].map((feature) => (
              <div
                key={feature.title}
                className="bg-card border border-line border-t-2 rounded-cu p-5 text-center shadow-card hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 group"
                style={{ borderTopColor: feature.topBorderColor }}
              >
                <div
                  className={`w-12 h-12 ${feature.iconBg} rounded-cu flex items-center justify-center mx-auto mb-4 transition-colors duration-200`}
                >
                  <feature.icon className={`w-6 h-6 ${feature.iconColor}`} strokeWidth={1.75} aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-foreground mb-1.5">{feature.title}</h3>
                <p className="text-sm text-muted leading-relaxed">{feature.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Loan Types ───────────────────────────────────────────────────── */}
        <section className="pb-16 sm:pb-20" aria-label="Loan types">
          <div className="text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-3">
              Choose Your Loan Type
            </h2>
            <p className="text-sm text-muted max-w-sm mx-auto leading-relaxed">
              Tailored options whether you have collateral to offer or prefer a
              quick personal loan.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[
              {
                secured: true,
                title: 'Secured Loan',
                features: [
                  'Lower interest rates',
                  'Higher loan amounts (up to ₹5 Cr)',
                  'Tenure up to 20 years',
                ],
                note: 'Requires collateral like property, vehicle, or gold.',
                leftBorderColor: 'var(--cu-blue)',
                iconBg: 'bg-accent-soft',
                iconColor: 'text-ink',
              },
              {
                secured: false, // the rupee icon (lucide IndianRupee)
                title: 'Unsecured Loan',
                features: [
                  'No collateral needed',
                  'Quick approval process',
                  'Loans up to ₹40 Lakhs',
                ],
                note: 'Personal loans based on income and credit profile.',
                leftBorderColor: 'var(--cu-yellow)',
                iconBg: 'bg-gold-soft',
                iconColor: 'text-warning-text',
              },
            ].map((loan) => (
              <div
                key={loan.title}
                className="bg-card border border-line border-l-[3px] rounded-cu p-7 hover:shadow-md transition-all duration-200 group flex flex-col"
                style={{ borderLeftColor: loan.leftBorderColor }}
              >
                {/* Header */}
                <div className="flex items-center gap-4 mb-6">
                  <div
                    className={`w-12 h-12 ${loan.iconBg} rounded-cu flex items-center justify-center flex-shrink-0 transition-colors duration-200`}
                  >
                    {loan.secured ? (
                      <ShieldCheck className={`w-6 h-6 ${loan.iconColor}`} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <IndianRupee className={`w-6 h-6 ${loan.iconColor}`} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-foreground">{loan.title}</h3>
                </div>

                {/* Feature list */}
                <ul className="space-y-3 mb-2 flex-1">
                  {loan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm text-body">
                      <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0 mt-0.5" aria-hidden="true" />
                      {f}
                    </li>
                  ))}
                </ul>

                {/* Footer */}
                <div className="pt-5 border-t border-line">
                  <p className="text-xs text-faint mb-4 leading-relaxed">{loan.note}</p>
                  <Button href={applyHref} variant="outline" size="sm" className="w-full">
                    Apply for {loan.title}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Bottom CTA ────────────────────────────────────────────────────── */}
        <section className="pb-16 sm:pb-24" aria-label="Call to action">
          <div className="relative overflow-hidden bg-brand rounded-cu py-14 px-6 sm:px-14 text-center">
            {/* Decorative shapes */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 -right-16 w-64 h-64 bg-white/[0.04] rounded-full"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-12 -left-12 w-48 h-48 bg-gold/[0.07] rounded-full"
            />

            <div className="relative">
              <p className="text-gold text-xs font-bold tracking-[0.2em] uppercase mb-4">
                Start Your Journey
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mb-3">
                Ready to get started?
              </h2>
              <p className="text-white/60 text-sm mb-8 max-w-xs mx-auto leading-relaxed">
                Apply now and get an instant eligibility check — it only takes a few minutes.
              </p>
              <Button
                href={applyHref}
                variant="gold"
                size="lg"
                className="w-full sm:w-auto shadow-lg hover:shadow-xl"
              >
                Start Application
              </Button>
            </div>
          </div>
        </section>

      </main>

      <SiteFooter basePath={basePath} />
    </div>
  );
}
