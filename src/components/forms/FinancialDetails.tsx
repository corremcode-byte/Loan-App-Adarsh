'use client';

import React, { useEffect } from 'react';
import { CheckCircle2, ChevronDown, Info, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react';
import Input from '@/components/ui/Input';
import { FIELD_ERROR, FIELD_LABEL, REQUIRED_MARK, controlClass } from '@/components/ui/fieldStyles';
import Select from '@/components/ui/Select';
import { CardTitle, CardDescription } from '@/components/ui/Card';
import { ExistingLoan } from '@/types';
import { toMonthlyEMI } from '@/lib/emi';
import { formatINR } from '@/lib/money';
import { validateGSTIN } from '@/lib/gstinValidation';
import { MAX_OUTSTANDING_AMOUNT } from '@/lib/formValidation';

interface FinancialDetailsProps {
  data: {
    occupation: string;
    employerName: string;
    monthlyIncome: number;
    yearsOfExperience: number;
    existingLoans: ExistingLoan[];
    cibilScore: number;
  };
  hasExistingLoans: 'yes' | 'no' | '';
  onHasExistingLoansChange: (value: 'yes' | 'no') => void;
  onChange: (field: string, value: string | number | ExistingLoan[]) => void;
  errors?: Record<string, string>;
  gstinNumber: string;
  onGstinChange: (value: string) => void;
}

export default function FinancialDetails({
  data,
  hasExistingLoans,
  onHasExistingLoansChange,
  onChange,
  errors = {},
  gstinNumber,
  onGstinChange,
}: FinancialDetailsProps) {
  const [loanCount, setLoanCount] = React.useState<number>(() => {
    return data.existingLoans.length || 0;
  });

  // Local display state for business annual turnover.
  // The parent stores the monthly equivalent (Math.ceil(annualTurnover / 12)) in monthlyIncome.
  const [annualTurnover, setAnnualTurnover] = React.useState<number>(() => {
    return data.occupation === 'business' && data.monthlyIncome > 0
      ? data.monthlyIncome * 12
      : 0;
  });

  // Raw-string display states — allow intermediate/invalid input without corrupting form state.
  // Pattern: type="text" + inputMode="numeric"; only /^\d+$/ strings update parent form state.
  const [rawTurnover, setRawTurnover] = React.useState<string>(() =>
    data.occupation === 'business' && data.monthlyIncome > 0
      ? String(data.monthlyIncome * 12)
      : ''
  );
  const [rawMonthlyIncome, setRawMonthlyIncome] = React.useState<string>(() =>
    data.occupation !== 'business' && data.monthlyIncome > 0
      ? String(data.monthlyIncome)
      : ''
  );
  const [rawExperience, setRawExperience] = React.useState<string>(() =>
    data.yearsOfExperience > 0 ? String(data.yearsOfExperience) : ''
  );
  const [rawCibil, setRawCibil] = React.useState<string>(() =>
    data.cibilScore > 0 ? String(data.cibilScore) : ''
  );

  // GSTIN verification UI state — gstinNumber is lifted to page.tsx for submission-path validation.
  const [gstinVerified, setGstinVerified] = React.useState(false);
  const [gstinVerifying, setGstinVerifying] = React.useState(false);
  const [gstinError, setGstinError] = React.useState('');

  // Track previous occupation so we can reset income + GSTIN on occupation change.
  const prevOccupationRef = React.useRef(data.occupation);

  const occupationOptions = [
    { value: 'salaried', label: 'Salaried' },
    { value: 'self-employed', label: 'Self Employed' },
    { value: 'business', label: 'Business Owner' },
    { value: 'retired', label: 'Retired' },
  ];

  const loanTypeOptions = [
    { value: 'home-loan', label: 'Home Loan' },
    { value: 'car-loan', label: 'Car Loan' },
    { value: 'personal-loan', label: 'Personal Loan' },
    { value: 'education-loan', label: 'Education Loan' },
    { value: 'credit-card', label: 'Credit Card EMI' },
    { value: 'gold-loan', label: 'Gold Loan' },
    { value: 'business-loan', label: 'Business Loan' },
    { value: 'other', label: 'Other' },
  ];

  const tenureOptions = [
    { value: 'monthly', label: 'Monthly' },
    { value: 'quarterly', label: 'Quarterly' },
    { value: 'half-yearly', label: 'Half-Yearly' },
    { value: 'yearly', label: 'Yearly' },
  ];

  // Reset income and GSTIN state whenever the user switches occupation type.
  useEffect(() => {
    if (data.occupation !== prevOccupationRef.current) {
      prevOccupationRef.current = data.occupation;
      setAnnualTurnover(0);
      setRawTurnover('');
      setRawMonthlyIncome('');
      onChange('monthlyIncome', 0);
      onGstinChange('');
      setGstinVerified(false);
      setGstinVerifying(false);
      setGstinError('');
    }
  }, [data.occupation, onChange, onGstinChange]);

  // When hasExistingLoans changes to 'no', clear existing loans
  useEffect(() => {
    if (hasExistingLoans === 'no') {
      setLoanCount(0);
      onChange('existingLoans', []);
    }
  }, [hasExistingLoans, onChange]);

  // When loan count changes, adjust the existing loans array
  useEffect(() => {
    if (hasExistingLoans === 'yes' && loanCount > 0) {
      const currentLoans = [...data.existingLoans];

      if (currentLoans.length < loanCount) {
        for (let i = currentLoans.length; i < loanCount; i++) {
          currentLoans.push({
            loanType: '',
            outstandingAmount: 0,
            emi: 0,
            tenure: 'monthly',
          });
        }
        onChange('existingLoans', currentLoans);
      } else if (currentLoans.length > loanCount) {
        onChange('existingLoans', currentLoans.slice(0, loanCount));
      }
    }
  }, [loanCount, hasExistingLoans]);

  const handleLoanUpdate = (
    index: number,
    field: keyof ExistingLoan,
    value: string | number
  ) => {
    const updatedLoans = [...data.existingLoans];
    updatedLoans[index] = { ...updatedLoans[index], [field]: value };
    onChange('existingLoans', updatedLoans);
  };

  // TODO: Replace this simulation with a real GSTIN verification API call.
  // Expected integration point:
  //   POST /api/verify-gstin  { gstin: gstinNumber }
  //   Response: { verified: boolean, businessName: string, businessAge: number, registrationDate: string }
  // On success: setGstinVerified(true) and store the API response fields.
  // On failure: display the API error message inline.
  const handleVerifyGstin = () => {
    if (!gstinNumber.trim()) return;

    // Validate format and checksum before the simulated API call.
    const validationError = validateGSTIN(gstinNumber);
    if (validationError) {
      setGstinError(validationError);
      setGstinVerified(false);
      return;
    }

    setGstinError('');
    setGstinVerifying(true);
    setGstinVerified(false);
    setTimeout(() => {
      setGstinVerifying(false);
      setGstinVerified(true);
    }, 1200);
  };

  // AF-4: normalize to monthly equivalents so the display matches the eligibility calculation
  const totalEMI = data.existingLoans.reduce(
    (sum, loan) => sum + toMonthlyEMI(loan.emi || 0, loan.tenure),
    0
  );

  return (
    <div className="max-w-2xl mx-auto">
      <div className="text-center mb-8">
        <CardTitle>Financial Details</CardTitle>
        <CardDescription className="mt-2">
          Please provide your employment and financial information
        </CardDescription>
      </div>

      <div className="space-y-6">
        <Select
          label="Occupation Type"
          options={occupationOptions}
          value={data.occupation}
          onChange={(e) => onChange('occupation', e.target.value)}
          error={errors.occupation}
          required
        />

        <Input
          label={
            data.occupation === 'salaried'
              ? 'Employer Name'
              : data.occupation === 'business'
              ? 'Business Name'
              : 'Source of Income'
          }
          placeholder={
            data.occupation === 'salaried'
              ? 'Enter your company name'
              : data.occupation === 'business'
              ? 'Enter your business name'
              : 'Enter source of income'
          }
          value={data.employerName}
          onChange={(e) => onChange('employerName', e.target.value)}
          error={errors.employerName}
          maxLength={50}
          required
        />

        {/* ── GSTIN Verification — Business applicants only ── */}
        {data.occupation === 'business' && (
          <div className="border border-line rounded-cu p-5 bg-raised">
            <h4 className="text-base font-semibold text-foreground mb-3">
              GSTIN Verification
            </h4>

            {/* GSTIN input + Verify button */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <Input
                  label="GSTIN Number"
                  placeholder="e.g. 22AAAAA0000A1Z5"
                  value={gstinNumber}
                  onChange={(e) => {
                    onGstinChange(e.target.value.toUpperCase());
                    // Reset verification and any error if the user edits the GSTIN
                    if (gstinVerified) setGstinVerified(false);
                    if (gstinError) setGstinError('');
                  }}
                  error={gstinError || errors.gstin || undefined}
                />
              </div>
              <div className="sm:pt-[26px]">
                <button
                  type="button"
                  onClick={handleVerifyGstin}
                  disabled={!gstinNumber.trim() || gstinVerifying}
                  className="inline-flex h-10 w-full sm:w-auto items-center justify-center px-4 bg-brand text-white text-sm font-semibold rounded-cu-sm hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  {gstinVerifying ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Verifying...
                    </span>
                  ) : (
                    'Verify GSTIN'
                  )}
                </button>
              </div>
            </div>

            {/* Verification result — shown after successful simulation */}
            {gstinVerified && (
              <div className="mt-4 p-4 bg-success-bg border border-success/30 rounded-cu-sm">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck className="w-5 h-5 text-success flex-shrink-0" aria-hidden="true" />
                  <span className="text-sm font-semibold text-success-text">
                    Business Verified
                  </span>
                </div>
                {/* TODO: Replace the placeholder value below with businessAge from the API response */}
                <p className="text-sm text-success-text ml-7">
                  Business Age:{' '}
                  <span className="font-medium">4 Years</span>
                </p>
              </div>
            )}

            {/* Business age requirement — informational notice, always visible for business owners */}
            <div className="mt-3 flex items-start gap-2 p-3 bg-info-bg rounded-cu-sm">
              <Info className="w-4 h-4 text-accent flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs text-info-text">
                Business must be at least 3 years old to be eligible for loan approval.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* ── Income field — label and value handling change based on occupation ── */}
          {data.occupation === 'business' ? (
            <Input
              label="Annual Turnover"
              type="text"
              inputMode="numeric"
              placeholder="Enter annual turnover"
              value={rawTurnover}
              onChange={(e) => {
                const raw = e.target.value;
                setRawTurnover(raw);
                if (raw === '') {
                  setAnnualTurnover(0);
                  onChange('monthlyIncome', 0);
                  return;
                }
                if (/^\d+$/.test(raw)) {
                  const n = Number(raw);
                  if (Number.isFinite(n)) {
                    setAnnualTurnover(n);
                    // Math.ceil preserves ₹60Cr / ₹5Cr monthly boundary (no rounding-down slippage)
                    onChange('monthlyIncome', Math.ceil(n / 12));
                  }
                }
              }}
              onBlur={() => {
                if (rawTurnover !== '' && !/^\d+$/.test(rawTurnover)) {
                  setRawTurnover(annualTurnover > 0 ? String(annualTurnover) : '');
                }
              }}
              error={errors.monthlyIncome}
              helperText="Annual business turnover in INR (minimum ₹1,00,00,000)"
              required
            />
          ) : (
            <Input
              label={data.occupation === 'salaried' ? 'Monthly Salary' : 'Monthly Income'}
              type="text"
              inputMode="numeric"
              placeholder={
                data.occupation === 'salaried'
                  ? 'Enter monthly salary'
                  : 'Enter monthly income'
              }
              value={rawMonthlyIncome}
              onChange={(e) => {
                const raw = e.target.value;
                setRawMonthlyIncome(raw);
                if (raw === '') { onChange('monthlyIncome', 0); return; }
                if (/^\d+$/.test(raw)) {
                  const n = Number(raw);
                  if (Number.isFinite(n)) onChange('monthlyIncome', n);
                }
              }}
              onBlur={() => {
                if (rawMonthlyIncome !== '' && !/^\d+$/.test(rawMonthlyIncome)) {
                  setRawMonthlyIncome(data.monthlyIncome > 0 ? String(data.monthlyIncome) : '');
                }
              }}
              error={errors.monthlyIncome}
              helperText={
                data.occupation === 'salaried'
                  ? 'Net monthly salary in INR (minimum ₹35,000)'
                  : 'Net monthly income in INR (minimum ₹35,000)'
              }
              required
            />
          )}

          <Input
            label="Years of Experience"
            type="text"
            inputMode="numeric"
            placeholder="Enter years"
            value={rawExperience}
            onChange={(e) => {
              const raw = e.target.value;
              setRawExperience(raw);
              if (raw === '') { onChange('yearsOfExperience', 0); return; }
              if (/^\d+$/.test(raw)) {
                const n = Number(raw);
                if (Number.isFinite(n)) onChange('yearsOfExperience', n);
              }
            }}
            onBlur={() => {
              if (rawExperience !== '' && !/^\d+$/.test(rawExperience)) {
                setRawExperience(data.yearsOfExperience > 0 ? String(data.yearsOfExperience) : '');
              }
            }}
            error={errors.yearsOfExperience}
            helperText={
              data.occupation === 'business'
                ? 'Years in business (minimum 3)'
                : 'Total work experience (minimum 3 years)'
            }
            required
          />
        </div>

        {/* ── Existing Loans Section ── */}
        <div className="border-t border-line pt-6">
          <div className="mb-6">
            <h4 className="text-base font-semibold text-foreground mb-2">
              Existing Loans
            </h4>
            <p className="text-sm text-muted mb-4">
              Do you have any existing loans or EMIs?
            </p>

            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => onHasExistingLoansChange('no')}
                className={`flex-1 h-11 px-4 rounded-cu-sm border text-sm font-medium transition-colors ${
                  hasExistingLoans === 'no'
                    ? 'border-accent bg-info-bg text-info-text'
                    : errors.hasExistingLoans
                    ? 'border-danger hover:border-danger text-body'
                    : 'border-line hover:border-line-strong text-body'
                }`}
              >
                No
              </button>
              <button
                type="button"
                onClick={() => onHasExistingLoansChange('yes')}
                className={`flex-1 h-11 px-4 rounded-cu-sm border text-sm font-medium transition-colors ${
                  hasExistingLoans === 'yes'
                    ? 'border-accent bg-info-bg text-info-text'
                    : errors.hasExistingLoans
                    ? 'border-danger hover:border-danger text-body'
                    : 'border-line hover:border-line-strong text-body'
                }`}
              >
                Yes
              </button>
            </div>
            {errors.hasExistingLoans && (
              <p className={FIELD_ERROR}>{errors.hasExistingLoans}</p>
            )}
          </div>

          {hasExistingLoans === 'yes' && (
            <div className="mb-6">
              <label htmlFor="existing-loan-count" className={FIELD_LABEL}>
                How many existing loans do you have?
              </label>
              <div className="relative">
                <select
                  id="existing-loan-count"
                  value={loanCount}
                  onChange={(e) => setLoanCount(parseInt(e.target.value) || 0)}
                  className={`${controlClass()} appearance-none`}
                  style={{ paddingRight: '2.5rem' }}
                >
                  <option value={0}>Select number of loans</option>
                  {[1, 2, 3, 4, 5].map((num) => (
                    <option key={num} value={num}>
                      {num} {num === 1 ? 'loan' : 'loans'}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              </div>
            </div>
          )}

          {hasExistingLoans === 'yes' && loanCount > 0 && (
            <div className="space-y-6">
              {data.existingLoans.map((loan, index) => (
                <div
                  key={index}
                  className="p-4 border border-line rounded-cu-sm bg-raised"
                >
                  <h5 className="font-medium text-foreground mb-4">
                    Loan {index + 1} Details
                  </h5>
                  <div className="space-y-4">
                    <Select
                      label="Loan Type"
                      options={loanTypeOptions}
                      value={loan.loanType}
                      onChange={(e) =>
                        handleLoanUpdate(index, 'loanType', e.target.value)
                      }
                      error={errors[`loanType_${index}`]}
                      required
                    />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {/* Outstanding Loan Amount — with information tooltip */}
                      <div>
                        <label
                          htmlFor={`outstanding-amount-${index}`}
                          className={FIELD_LABEL}
                        >
                          Outstanding Loan Amount
                          <span className={REQUIRED_MARK} aria-hidden="true">*</span>
                          {/* Info icon + tooltip */}
                          <span className="relative inline-block ml-1.5 align-middle group">
                            <Info className="w-4 h-4 text-faint cursor-help" aria-hidden="true" />
                            <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 px-3 py-2 bg-card text-foreground border border-line text-xs font-normal rounded-cu-sm leading-relaxed opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none z-20 text-center shadow-popover">
                              Outstanding Loan Amount is the remaining amount that is still left to be repaid on your existing loan.
                              {/* Downward arrow */}
                              <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-card" />
                            </span>
                          </span>
                        </label>
                        <Input
                          id={`outstanding-amount-${index}`}
                          type="text"
                          inputMode="numeric"
                          placeholder="Enter amount"
                          value={loan.outstandingAmount > 0 ? String(loan.outstandingAmount) : ''}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') { handleLoanUpdate(index, 'outstandingAmount', 0); return; }
                            if (/^\d+$/.test(raw)) {
                              const n = Number(raw);
                              if (Number.isFinite(n)) handleLoanUpdate(index, 'outstandingAmount', n);
                            }
                          }}
                          error={
                            loan.outstandingAmount > MAX_OUTSTANDING_AMOUNT
                              ? 'Outstanding amount must not exceed ₹5,00,00,00,000 (500 Crore)'
                              : errors[`outstandingAmount_${index}`]
                          }
                          required
                        />
                      </div>

                      <Input
                        label="EMI Amount"
                        type="text"
                        inputMode="numeric"
                        placeholder="Enter EMI"
                        value={loan.emi > 0 ? String(loan.emi) : ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') { handleLoanUpdate(index, 'emi', 0); return; }
                          if (/^\d+$/.test(raw)) {
                            const n = Number(raw);
                            if (Number.isFinite(n)) handleLoanUpdate(index, 'emi', n);
                          }
                        }}
                        required
                      />
                      <Select
                        label="EMI Frequency"
                        options={tenureOptions}
                        value={loan.tenure || 'monthly'}
                        onChange={(e) =>
                          handleLoanUpdate(index, 'tenure', e.target.value)
                        }
                        required
                      />
                    </div>
                  </div>
                </div>
              ))}

              {data.existingLoans.some((loan) => loan.emi > 0) && (
                <div className="flex justify-between p-4 bg-info-bg rounded-cu-sm">
                  <span className="font-medium text-info-text">
                    Total Monthly EMI Obligation
                  </span>
                  <span className="font-semibold text-info-text">
                    {formatINR(totalEMI)}
                  </span>
                </div>
              )}
            </div>
          )}

          {hasExistingLoans === 'no' && (
            <div className="p-4 bg-success-bg rounded-cu-sm text-center">
              <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" aria-hidden="true" />
              <p className="text-success-text font-medium">No existing loans</p>
              <p className="text-sm text-success-text">
                This improves your loan eligibility
              </p>
            </div>
          )}
        </div>

        {/* ── CIBIL Score Section ── */}
        <div className="border-t border-line pt-6">
          <div className="mb-4">
            <h4 className="text-base font-semibold text-foreground mb-1">
              CIBIL Score
            </h4>
            <p className="text-sm text-muted">
              Enter your credit score. A score of 700 or above is required to proceed.
            </p>
          </div>

          <Input
            label="CIBIL Score"
            type="text"
            inputMode="numeric"
            placeholder="Enter your CIBIL score (300–900)"
            value={rawCibil}
            onChange={(e) => {
              const raw = e.target.value;
              setRawCibil(raw);
              if (raw === '') { onChange('cibilScore', 0); return; }
              if (/^\d+$/.test(raw)) {
                const n = Number(raw);
                if (Number.isFinite(n)) onChange('cibilScore', n > 900 ? 900 : n);
              }
            }}
            onBlur={() => {
              // Snap display to actual capped form value on blur
              setRawCibil(data.cibilScore > 0 ? String(data.cibilScore) : '');
            }}
            error={errors.cibilScore}
            helperText="Your credit score from CIBIL, ranges from 300 to 900"
            required
          />

          {/* Success — score meets the threshold */}
          {data.cibilScore >= 700 && (
            <div className="mt-3 flex items-center gap-3 p-4 bg-success-bg rounded-cu-sm">
              <CheckCircle2 className="w-5 h-5 text-success flex-shrink-0" aria-hidden="true" />
              <p className="text-sm font-medium text-success-text">
                Your CIBIL score meets the minimum requirement. You may continue.
              </p>
            </div>
          )}

          {/* Warning — score entered but below threshold.
              Hidden once the parent sets errors.cibilScore (red Input error takes over). */}
          {data.cibilScore > 0 && data.cibilScore < 700 && !errors.cibilScore && (
            <div className="mt-3 flex items-start gap-3 p-4 bg-warning-bg rounded-cu-sm">
              <TriangleAlert className="w-5 h-5 text-warning flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm text-warning-text">
                Minimum required CIBIL score is 700. Your current score of{' '}
                <span className="font-semibold">{data.cibilScore}</span> does not meet
                this requirement.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
