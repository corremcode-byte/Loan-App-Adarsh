import type { Metadata } from "next";
import Link from 'next/link';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';

/** Unknown address: the tab shows just "LOS" (UI round 2: "<Page> - LOS", unknown route = the app name). */
export const metadata: Metadata = { title: { absolute: "LOS" } };

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-12">
      <Card className="max-w-lg w-full text-center">
        <div className="py-6">
          <p className="text-sm font-semibold text-navy uppercase tracking-wide mb-2">404</p>
          <h1 className="text-2xl font-bold text-[#1E293B] mb-2">Page not found</h1>
          <p className="text-slate-500 mb-8 leading-relaxed">This page does not exist. Check the link, or start from the home page.</p>
          <Link href="/">
            <Button className="w-full sm:w-auto">Go to home</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
