import Card from '@/components/ui/Card';

/** Shown on an org's apply link while it is disabled or has LOS turned off (multi-org P5). */
export default function ApplyUnavailable({ orgName, message }: { orgName: string; message?: string }) {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-12">
      <Card className="max-w-lg w-full text-center">
        <div className="py-6">
          <h1 className="text-2xl font-bold text-[#1E293B] mb-2">Applications are closed</h1>
          <p className="text-slate-500 leading-relaxed">
            {message ?? `${orgName} is not accepting applications right now. Please try again later or contact ${orgName}.`}
          </p>
        </div>
      </Card>
    </div>
  );
}
