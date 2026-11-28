'use client';

import React, { useId } from 'react';
import Input from '@/components/ui/Input';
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
      <label htmlFor={inputId} className="block text-sm font-semibold text-foreground mb-1.5">
        {DOCUMENT_LABELS[kind]}
        {required ? <span className="text-red-500 ml-1" aria-hidden="true">*</span> : <span className="ml-1.5 text-xs font-normal text-slate-400">(optional)</span>}
      </label>
      <div className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 ${error ? 'border-red-400 bg-red-50/30' : 'border-slate-200 bg-white'}`}>
        <input
          id={inputId}
          type="file"
          accept={DOCUMENT_ACCEPT}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? errorId : null, helperId].filter(Boolean).join(' ')}
          className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-navy/10 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-navy hover:file:bg-navy/15 sm:w-auto sm:flex-1"
          onChange={(e) => onFileChange(kind, e.target.files?.[0] ?? null)}
        />
        {file && !error && (
          <span className="text-xs font-medium text-emerald-700">
            {formatSize(file.size)} selected
          </span>
        )}
      </div>
      <p id={helperId} className="mt-1.5 text-xs text-slate-500">
        {DOCUMENT_HINTS[kind]}. PDF, JPG or PNG, up to {MAX_DOCUMENT_MB} MB.
      </p>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-500">{error}</p>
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
      <div className="bg-white border border-slate-100 rounded-2xl shadow-sm p-7 sm:p-9">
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

          <div className="border-t border-slate-100 pt-5 space-y-5">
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

          {/* Info box — navy-tinted to match the premium theme */}
          <div className="bg-navy/[0.04] border border-navy/10 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-navy/10 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                <svg
                  className="w-4 h-4 text-navy"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                  aria-hidden="true"
                >
                  <path
                    fillRule="evenodd"
                    d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Why do we need these documents?
                </p>
                <p className="text-sm text-slate-500 mt-1 leading-relaxed">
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
