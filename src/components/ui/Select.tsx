'use client';

import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { FIELD_ERROR, FIELD_HELPER, FIELD_LABEL, REQUIRED_MARK, controlClass } from './fieldStyles';

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options: SelectOption[];
  placeholder?: string;
}

export default function Select({
  label,
  error,
  helperText,
  options,
  placeholder = 'Select an option',
  className = '',
  id,
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId  = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : generatedId);
  const errorId   = `${selectId}-error`;
  const helperId  = `${selectId}-helper`;

  const describedBy = [
    error      ? errorId  : null,
    helperText ? helperId : null,
  ]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={selectId}
          className={FIELD_LABEL}
        >
          {label}
          {props.required && <span className={REQUIRED_MARK} aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        <select
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${controlClass({ error: !!error, disabled: props.disabled })} appearance-none ${className}`}
          style={{ paddingRight: '2.5rem' }}
          {...props}
        >
          <option value="">{placeholder}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      </div>
      {error && (
        <p id={errorId} role="alert" className={FIELD_ERROR}>
          {error}
        </p>
      )}
      {helperText && !error && (
        <p id={helperId} className={FIELD_HELPER}>
          {helperText}
        </p>
      )}
    </div>
  );
}
