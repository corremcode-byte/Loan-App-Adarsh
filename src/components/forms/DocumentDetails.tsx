'use client';

import React, { useId } from 'react';
import { Info } from 'lucide-react';
import Input from '@/components/ui/Input';
import { FIELD_ERROR, FIELD_HELPER, FIELD_LABEL, REQUIRED_MARK } from '@/components/ui/fieldStyles';
import StepHeader from '@/components/apply/StepHeader';
import {
  DOCUMENT_ACCEPT, DOCUMENT_LABELS, MAX_DOCUMENT_MB, allowedDocumentKinds, requiredDocumentKinds, type DocumentKind,
} from '@/lib/documentRules';

interface DocumentDetailsProps {
  data: {
    panNumber: string;
    aadhaarNumber: string;
    loanType: string;
    occupation: string;
  };
  onChange: (field: string, value: string) => void;
  /** The chosen file per document kind. */
  files: Partial<Record<DocumentKind, File>>;
  /** A file chosen (or null to remove it). The page checks it and sets errors[`document_<kind>`]. */
  onFileChange: (kind: DocumentKind, file: File | null) => void;
  errors?: Record<string, string>;
}

const DOCUMENT_HINTS: Record<DocumentKind, string> = {
  pan: 'A clear photo or scan of your PAN card',
  aadhaar: 'A clear photo or scan of your Aadhaar card (front and back in one file if possible)',
  bank_statement: 'Your latest bank statement, preferably the last 6 months',
  salary_slip: 'Your latest salary slip',
};

const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function DocumentUpload({
  kind, required, file, error, onFileChange,
}: { kind: DocumentKind; required: boolean; file?: File; error?: string; onFileChange: (kind: DocumentKind, file: File | null) => void }) {
  const inputId = `document-${kind}-${useId()}`;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;
  return (
    <div className="w-full" data-document-kind={kind}>
      <label htmlFor={inputId} className={FIELD_LABEL}>
        {DOCUMENT_LABELS[kind]}
        {required && <span className={REQUIRED_MARK} aria-hidden="true">*</span>}
      </label>
      <div className={`flex flex-wrap items-center gap-3 rounded-cu-sm border px-4 py-3 ${error ? 'border-danger bg-card' : 'border-line-strong bg-card'}`}>
        <input
          id={inputId}
          type="file"
          accept={DOCUMENT_ACCEPT}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? errorId : null, helperId].filter(Boolean).join(' ')}
          className="block w-full text-sm text-body file:mr-3 file:h-8 file:rounded-cu-sm file:border file:border-line-strong file:bg-card file:px-3 file:text-sm file:font-medium file:text-body hover:file:bg-subtle sm:w-auto sm:flex-1"
          onChange={(e) => onFileChange(kind, e.target.files?.[0] ?? null)}
        />
        {file && !error && (
          <span className="text-xs font-medium text-success-text">
            {formatSize(file.size)} selected
          </span>
        )}
      </div>
      <p id={helperId} className={FIELD_HELPER}>
        {DOCUMENT_HINTS[kind]}. PDF, JPG or PNG, up to {MAX_DOCUMENT_MB} MB.
      </p>
      {error && (
        <p id={errorId} role="alert" className={FIELD_ERROR}>{error}</p>
      )}
    </div>
  );
}

export default function DocumentDetails({
  data,
  onChange,
  files,
  onFileChange,
  errors = {},
}: DocumentDetailsProps) {
  const required = requiredDocumentKinds(data);
  const shown = allowedDocumentKinds(data);
  const formatPAN = (value: string) => {
    // Bug 18: strip non-alphanumeric chars first, then uppercase and trim to 10
    return value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
  };

  const formatAadhaar = (value: string) => {
    // Aadhaar format: 0000 0000 0000 (12 digits)
    const numbers = value.replace(/\D/g, '').slice(0, 12);
    const parts = [];
    for (let i = 0; i < numbers.length; i += 4) {
      parts.push(numbers.slice(i, i + 4));
    }
    return parts.join(' ');
  };

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-card border border-line rounded-cu shadow-card p-4 sm:p-6">
        <StepHeader
          title="Document Details"
          description="Please provide your KYC document numbers and upload your documents"
        />

        <div className="space-y-5">
          <Input
            label="PAN Number"
            placeholder="AAAAA0000A"
            value={data.panNumber}
            onChange={(e) => onChange('panNumber', formatPAN(e.target.value))}
            error={errors.panNumber}
            helperText="Permanent Account Number (10 characters)"
            maxLength={10}
            required
          />

          <Input
            label="Aadhaar Number"
            placeholder="0000 0000 0000"
            value={data.aadhaarNumber}
            onChange={(e) =>
              onChange('aadhaarNumber', formatAadhaar(e.target.value))
            }
            error={errors.aadhaarNumber}
            helperText="12-digit Aadhaar number"
            maxLength={14}
            required
          />

          <div className="border-t border-line pt-5 space-y-5">
            <p className="text-sm font-semibold text-foreground">Upload documents</p>
            {shown.map((kind) => (
              <DocumentUpload
                key={kind}
                kind={kind}
                required={required.includes(kind)}
                file={files[kind]}
                error={errors[`document_${kind}`]}
                onFileChange={onFileChange}
              />
            ))}
          </div>

          {/* Info box (status "info" tint from the Correm tokens) */}
          <div className="bg-info-bg border border-line rounded-cu p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-card rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                <Info className="w-4 h-4 text-accent" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Why do we need these documents?
                </p>
                <p className="text-sm text-muted mt-1 leading-relaxed">
                  PAN and Aadhaar are mandatory for loan processing as per RBI
                  guidelines. Your documents are sent securely to our loan team,
                  who use them only to verify your application.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
