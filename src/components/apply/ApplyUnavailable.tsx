import Card from '@/components/ui/Card';

/** Shown on an org's apply link while it is disabled or has LOS turned off (multi-org P5). */
export default function ApplyUnavailable({ orgName, message }: { orgName: string; message?: string }) {
  return (
    <div className="min-h-screen bg-page flex items-center justify-center px-4 py-12">
      <Card className="max-w-lg w-full text-center">
        <div className="py-6">
          <h1 className="text-xl font-semibold text-foreground mb-2">Applications are closed</h1>
          <p className="text-muted leading-relaxed">
            {message ?? `${orgName} is not accepting applications right now. Please try again later or contact ${orgName}.`}
          </p>
        </div>
      </Card>
    </div>
  );
}
