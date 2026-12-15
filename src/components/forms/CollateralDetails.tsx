'use client';

import React from 'react';
import { TriangleAlert } from 'lucide-react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { CardTitle, CardDescription } from '@/components/ui/Card';
import { Collateral } from '@/types';

interface CollateralDetailsProps {
  data: Collateral;
  onChange: (field: string, value: string | number) => void;
  errors?: Record<string, string>;
}

export default function CollateralDetails({
  data,
  onChange,
  errors = {},
}: CollateralDetailsProps) {
  // Raw-string state for estimated value — rejects scientific notation, decimals, negatives.
  const [rawEstimatedValue, setRawEstimatedValue] = React.useState<string>(
    data.estimatedValue > 0 ? String(data.estimatedValue) : ''
  );

  const propertyTypeOptions = [
    { value: 'residential', label: 'Residential Property' },
    { value: 'commercial', label: 'Commercial Property' },
    { value: 'land', label: 'Land/Plot' },
    { value: 'vehicle', label: 'Vehicle' },
    { value: 'gold', label: 'Gold/Jewelry' },
    { value: 'other', label: 'Other' },
  ];

  const ownershipOptions = [
    { value: 'self-owned', label: 'Self Owned' },
    { value: 'co-owned', label: 'Co-owned' },
    { value: 'parental', label: 'Parental Property' },
  ];

  return (
    <div className="max-w-2xl mx-auto">
      <div className="text-center mb-8">
        <CardTitle>Collateral Details</CardTitle>
        <CardDescription className="mt-2">
          Please provide details about the collateral for your secured loan
        </CardDescription>
      </div>

      <div className="space-y-6">
        <Select
          label="Property/Collateral Type"
          options={propertyTypeOptions}
          value={data.propertyType}
          onChange={(e) => onChange('propertyType', e.target.value)}
          error={errors.propertyType}
          required
        />

        <Input
          label="Estimated Value"
          type="text"
          inputMode="numeric"
          placeholder="Enter estimated value in INR"
          value={rawEstimatedValue}
          onChange={(e) => {
            const raw = e.target.value;
            setRawEstimatedValue(raw);
            if (raw === '') { onChange('estimatedValue', 0); return; }
            if (/^\d+$/.test(raw)) {
              const n = Number(raw);
              if (Number.isFinite(n)) onChange('estimatedValue', n);
            }
          }}
          onBlur={() => {
            if (rawEstimatedValue !== '' && !/^\d+$/.test(rawEstimatedValue)) {
              setRawEstimatedValue(data.estimatedValue > 0 ? String(data.estimatedValue) : '');
            }
          }}
          error={errors.estimatedValue}
          helperText="Current market value of the collateral"
          required
        />

        <Select
          label="Ownership Status"
          options={ownershipOptions}
          value={data.ownershipStatus}
          onChange={(e) => onChange('ownershipStatus', e.target.value)}
          error={errors.ownershipStatus}
          required
        />

        <Input
          label="Property/Collateral Address"
          placeholder="Enter the address of the collateral"
          value={data.propertyAddress}
          onChange={(e) => onChange('propertyAddress', e.target.value)}
          error={errors.propertyAddress}
          helperText="Full address where the collateral is located (max 150 characters)"
          maxLength={150}
          required
        />

        <div className="bg-warning-bg border border-warning/30 rounded-cu p-4">
          <div className="flex items-start gap-3">
            <TriangleAlert className="w-5 h-5 text-warning mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-warning-text">
                Important Note
              </p>
              <p className="text-sm text-warning-text mt-1">
                The collateral will be subject to valuation by our team. The
                final loan amount may vary based on the actual valuation.
                Property documents will be required for verification.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
