'use client';

import { Check, CheckCircle2, IndianRupee, ShieldCheck } from 'lucide-react';
import { CardTitle, CardDescription } from '@/components/ui/Card';

interface LoanTypeSelectorProps {
  selectedType: 'secured' | 'unsecured' | '';
  onSelect: (type: 'secured' | 'unsecured') => void;
}

export default function LoanTypeSelector({
  selectedType,
  onSelect,
}: LoanTypeSelectorProps) {
  const loanTypes = [
    {
      type: 'secured' as const,
      title: 'Secured Loan',
      description: 'Loan backed by collateral (property, vehicle, gold, etc.)',
      benefits: [
        'Lower interest rates',
        'Higher loan amounts',
        'Longer tenure options',
        'Better approval chances',
      ],
      icon: (
        <ShieldCheck className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
      ),
    },
    {
      type: 'unsecured' as const,
      title: 'Unsecured Loan',
      description: 'Personal loan without any collateral requirement',
      benefits: [
        'No collateral needed',
        'Quick processing',
        'Flexible usage',
        'Minimal documentation',
      ],
      icon: (
        <IndianRupee className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
      ),
    },
  ];

  return (
    <div className="max-w-3xl mx-auto">
      <div className="text-center mb-8">
        <CardTitle>Choose Your Loan Type</CardTitle>
        <CardDescription className="mt-2">
          Select the type of loan that best suits your needs
        </CardDescription>
      </div>

      {/* role="radiogroup" turns this into an accessible group of radio options.
          Tab moves focus to the group; Tab again exits. Space/Enter selects. */}
      <div
        role="radiogroup"
        aria-label="Loan type"
        className="grid md:grid-cols-2 gap-5"
      >
        {loanTypes.map((loan) => {
          const isSelected = selectedType === loan.type;

          return (
            <button
              key={loan.type}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelect(loan.type)}
              className={`w-full text-left rounded-cu border bg-card p-6 transition-all duration-200 ${
                isSelected
                  ? 'ring-2 ring-accent border-accent shadow-card'
                  : 'border-line hover:border-line-strong hover:shadow-md shadow-card'
              }`}
            >
              {/* Card header */}
              <div className="flex items-start gap-4">
                <div
                  className={`p-3 rounded-cu flex-shrink-0 transition-colors ${
                    isSelected ? 'bg-brand text-white' : 'bg-accent-soft text-ink'
                  }`}
                >
                  {loan.icon}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-base font-semibold text-foreground">{loan.title}</p>
                  <p className="text-sm text-muted mt-0.5 leading-relaxed">{loan.description}</p>
                </div>

                {/* Radio indicator */}
                <div
                  aria-hidden="true"
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${
                    isSelected ? 'border-accent bg-accent' : 'border-line-strong bg-card'
                  }`}
                >
                  {isSelected && (
                    <Check className="w-3 h-3 text-white" strokeWidth={3} aria-hidden="true" />
                  )}
                </div>
              </div>

              {/* Benefits list */}
              <div className="mt-4 pt-4 border-t border-line">
                <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-2.5">
                  Benefits
                </p>
                <ul className="space-y-1.5">
                  {loan.benefits.map((benefit) => (
                    <li key={benefit} className="text-sm text-body flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0" aria-hidden="true" />
                      {benefit}
                    </li>
                  ))}
                </ul>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
