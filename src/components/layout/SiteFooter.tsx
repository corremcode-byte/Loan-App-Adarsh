import Link from 'next/link';
import { Mail } from 'lucide-react';
import Logo from './Logo';
import { orgPath } from '@/lib/homeOrg';

/** `basePath`: the org's base path (lib/homeOrg.ts), so the quick links stay in that org's LOS. */
export default function SiteFooter({ basePath = '' }: { basePath?: string }) {
  return (
    <footer className="bg-navy text-faint dark:bg-card dark:border-t dark:border-line">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-8">

        {/* Multi-column grid */}
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 sm:gap-12">

          {/* Brand */}
          <div className="col-span-2 sm:col-span-1">
            <Logo size="sm" theme="dark" />
            <p className="mt-3 text-sm text-muted leading-relaxed max-w-xs">
              Fast, transparent loan processing for personal and secured loans.
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <p className="text-white/50 text-xs font-semibold uppercase tracking-widest mb-4">
              Quick Links
            </p>
            <ul className="space-y-2.5">
              {[
                { label: 'Home', href: orgPath(basePath, '/') },
                { label: 'Apply for Loan', href: orgPath(basePath, '/apply') },
                { label: 'EMI Calculator', href: orgPath(basePath, '/emi-calculator') },
              ].map(({ label, href }) => (
                <li key={label}>
                  <Link
                    href={href}
                    className="text-sm text-faint hover:text-white transition-colors"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div className="col-span-2 sm:col-span-1">
            <p className="text-white/50 text-xs font-semibold uppercase tracking-widest mb-4">
              Contact
            </p>
            <a
              href="mailto:contact@corremadvisory.com"
              className="inline-flex items-center gap-2 text-sm text-faint hover:text-white transition-colors break-all"
            >
              <Mail aria-hidden size={16} className="shrink-0" />
              contact@corremadvisory.com
            </a>
          </div>
        </div>

        {/* Divider + copyright */}
        <div className="border-t border-white/[0.08] mt-10 pt-6">
          <p className="text-xs text-muted">
            &copy; {new Date().getFullYear()} LOS. All rights reserved.
          </p>
        </div>

      </div>
    </footer>
  );
}
