'use client';

import { CheckCircle2, Info, TriangleAlert, Zap } from 'lucide-react';
import Card from '@/components/ui/Card';
import { EligibilityResult as EligibilityResultType } from '@/types';

interface EligibilityResultProps {
  result: EligibilityResultType;
}

export default function EligibilityResult({ result }: EligibilityResultProps) {
  const isApproved = result.status === 'likely_approved';

  return (
    <Card className="max-w-2xl mx-auto">
      <div className="text-center mb-6">
        <div
          className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center ${
            isApproved ? 'bg-success-bg text-success-text' : 'bg-warning-bg text-warning-text'
          }`}
        >
          {isApproved ? (
            <CheckCircle2 className="w-10 h-10" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <TriangleAlert className="w-10 h-10" strokeWidth={1.75} aria-hidden="true" />
          )}
        </div>

        <h2 className={`text-xl font-semibold mt-4 ${isApproved ? 'text-success-text' : 'text-warning-text'}`}>
          {isApproved ? 'Likely to be Approved!' : 'May Require Review'}
        </h2>
        <p className="text-muted mt-2 text-sm">
          Based on our assessment, your eligibility score is:
        </p>

        {/* Score Circle */}
        <div className="relative w-32 h-32 mx-auto mt-4">
          <svg className="w-full h-full" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="var(--cu-border)" strokeWidth="8" />
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke={isApproved ? 'var(--cu-success)' : 'var(--cu-warning)'}
              strokeWidth="8"
              strokeDasharray={`${result.score * 2.83} 283`}
              strokeLinecap="round"
              transform="rotate(-90 50 50)"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-3xl font-bold text-foreground">{result.score}%</span>
          </div>
        </div>
      </div>

      {/* Analysis */}
      <div className="border-t border-line pt-6">
        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-4">
          Our Analysis
        </h3>
        <ul className="space-y-3">
          {result.reasons.map((reason, index) => (
            <li key={index} className="flex items-start gap-3">
              <Info className="w-5 h-5 text-accent mt-0.5 flex-shrink-0" aria-hidden="true" />
              <span className="text-body text-sm leading-relaxed">{reason}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Recommendations */}
      {result.recommendations.length > 0 && (
        <div className="border-t border-line pt-6 mt-6">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-4">
            Recommendations
          </h3>
          <ul className="space-y-3">
            {result.recommendations.map((rec, index) => (
              <li key={index} className="flex items-start gap-3">
                <Zap className="w-5 h-5 text-warning mt-0.5 flex-shrink-0" aria-hidden="true" />
                <span className="text-body text-sm leading-relaxed">{rec}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Disclaimer */}
      <div className="mt-6 p-4 bg-raised rounded-cu border border-line">
        <p className="text-xs text-faint text-center leading-relaxed">
          <strong className="text-body">Disclaimer:</strong> This is an indicative assessment based on
          the information provided. Final approval is subject to verification of
          documents, credit score check, and other eligibility criteria. Our
          team will contact you for the final decision.
        </p>
      </div>
    </Card>
  );
}
