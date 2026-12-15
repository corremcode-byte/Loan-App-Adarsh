'use client';

import React, { useId } from 'react';
import { FIELD_ERROR, FIELD_HELPER, FIELD_LABEL, REQUIRED_MARK, controlClass } from './fieldStyles';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export default function Input({
  label,
  error,
  helperText,
  className = '',
  id,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId   = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : generatedId);
  const errorId   = `${inputId}-error`;
  const helperId  = `${inputId}-helper`;

  // Build aria-describedby from whichever elements are present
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
          htmlFor={inputId}
          className={FIELD_LABEL}
        >
          {label}
          {props.required && <span className={REQUIRED_MARK} aria-hidden="true">*</span>}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${controlClass({ error: !!error, disabled: props.disabled })} ${className}`}
        {...props}
      />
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
