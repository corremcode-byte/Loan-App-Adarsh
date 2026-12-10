import Card from '@/components/ui/Card';

/**
 * An org's LOS link while the org is disabled or has LOS turned off. Generic on
 * purpose: neither the org's name nor a form is shown.
 */
export default function OrgLinkInactive() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-12">
      <Card className="max-w-lg w-full text-center">
        <div className="py-6" data-testid="org-link-inactive">
          <h1 className="text-2xl font-bold text-[#1E293B] mb-2">This link is not active right now</h1>
          <p className="text-slate-500 leading-relaxed">Please try again later.</p>
        </div>
      </Card>
    </div>
  );
}
