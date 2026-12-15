'use client';

import React, { useId, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { parseInputDate, toInputDate } from '@/lib/correm-format';
import { FIELD_ERROR, FIELD_HELPER, FIELD_LABEL, REQUIRED_MARK, controlClass } from './fieldStyles';

interface DateInputProps {
  label?: string;
  /** The date as the code keeps it: yyyy-mm-dd ('' = none). */
  value: string;
  /** Called with yyyy-mm-dd, or '' while the typed text is not a whole valid date (like a native date input). */
  onChange: (value: string) => void;
  error?: string;
  helperText?: string;
  /** yyyy-mm-dd bounds, passed to the calendar picker (the same as the native input's min / max). */
  min?: string;
  max?: string;
  required?: boolean;
  id?: string;
}

/** Keeps digits only and puts the slashes in: "05012026" -> "05/01/2026". */
function maskDate(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Date field shown as dd/mm/yyyy (UI round 3, the LMS DateInputDDMMYYYY model) with a lucide Calendar button
 * that opens the browser's date picker. The value given to the code stays yyyy-mm-dd.
 */
export default function DateInput({
  label, value, onChange, error, helperText, min, max, required, id,
}: DateInputProps) {
  const generatedId = useId();
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : generatedId);
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;
  const pickerRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState(() => toInputDate(value));
  // A new value from outside (a restored draft, the picker): show it, unless the text already means it.
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    if ((parseInputDate(text) ?? '') !== value) setText(toInputDate(value));
  }

  const describedBy = [error ? errorId : null, helperText ? helperId : null].filter(Boolean).join(' ') || undefined;

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker) return;
    try {
      picker.showPicker();
    } catch {
      picker.focus();
      picker.click();
    }
  };

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className={FIELD_LABEL}>
          {label}
          {required && <span className={REQUIRED_MARK} aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="bday"
          placeholder="dd/mm/yyyy"
          maxLength={10}
          value={text}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={controlClass({ error: !!error })}
          style={{ paddingRight: '2.75rem' }}
          onChange={(e) => {
            const next = maskDate(e.target.value);
            setText(next);
            const iso = parseInputDate(next) ?? '';
            setShownValue(iso);
            onChange(iso);
          }}
        />
        <button
          type="button"
          onClick={openPicker}
          aria-label="Open calendar"
          className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-cu-sm text-muted hover:bg-subtle hover:text-foreground"
        >
          <Calendar className="h-4 w-4" aria-hidden="true" />
        </button>
        {/* The browser's own date picker, opened by the Calendar button; hidden from view and from the tab order. */}
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          min={min}
          max={max}
          onChange={(e) => onChange(e.target.value)}
          className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
        />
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
