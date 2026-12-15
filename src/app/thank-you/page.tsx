import type { Metadata } from "next";
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { isOrgSlug } from '@/lib/orgs';
import { orgBasePath, orgPath } from '@/lib/homeOrg';

export const metadata: Metadata = { title: "Thank You" };

/**
 * After an application. `?org=<slug>` (set by the apply form of /<slug>/apply)
 * keeps "Back to Home" and "EMI Calculator" in that org's LOS; without it, the home org's.
 */
export default async function ThankYouPage({ searchParams }: { searchParams: Promise<{ org?: string | string[] }> }) {
  const { org } = await searchParams;
  const slug = typeof org === 'string' ? org.toLowerCase() : '';
  const basePath = isOrgSlug(slug) ? orgBasePath(slug) : '';
  return (
    <div className="min-h-screen bg-page flex items-center justify-center px-4 py-12">
      <Card className="max-w-lg w-full text-center">
        <div className="py-6">
          {/* Success Icon */}
          <div className="w-20 h-20 bg-success-bg rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 className="w-10 h-10 text-success-text" strokeWidth={1.75} aria-hidden="true" />
          </div>

          {/* Message */}
          <h1 className="text-xl font-semibold text-foreground mb-2">Application Submitted!</h1>
          <p className="text-muted mb-8 leading-relaxed">
            Your loan application has been received. Our team will review it and get back to you shortly.
          </p>

          {/* Next Steps */}
          <div className="bg-raised rounded-cu p-6 mb-8 text-left border border-line">
            <h2 className="font-semibold text-foreground mb-4 text-sm uppercase tracking-wide">What happens next?</h2>
            <ul className="space-y-4">
              {[
                {
                  title: 'Application Review',
                  desc: 'Our team will review your application within 24–48 hours.',
                },
                {
                  title: 'Document Verification',
                  desc: 'We may contact you for additional documents if required.',
                },
                {
                  title: 'Final Decision',
                  desc: 'You will receive a call from our team regarding the loan approval.',
                },
              ].map((item, i) => (
                <li key={i} className="flex items-start gap-4">
                  <div className="w-7 h-7 bg-brand text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">
                    {i + 1}
                  </div>
                  <div>
                    <p className="font-semibold text-foreground text-sm">{item.title}</p>
                    <p className="text-xs text-muted mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div className="text-xs text-faint mb-8">
            <p>For queries, reach us at</p>
            <p className="font-medium text-body mt-0.5">support@corremadvisory.com</p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href={orgPath(basePath, '/')}>
              <Button variant="outline" className="w-full sm:w-auto">Back to Home</Button>
            </Link>
            <Link href={orgPath(basePath, '/emi-calculator')}>
              <Button className="w-full sm:w-auto">EMI Calculator</Button>
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
