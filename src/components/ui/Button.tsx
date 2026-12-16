'use client';

import React from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'success' | 'gold';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  fullWidth?: boolean;
  children: React.ReactNode;
  /**
   * When provided the component renders a Next.js <Link> styled as a button
   * instead of a <button> element.  Avoids the invalid <a><button> nesting
   * that occurs when a <Link> wraps a <Button>.
   */
  href?: string;
}

export default function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  children,
  className = '',
  disabled,
  href,
  ...props
}: ButtonProps) {
  // UI round 3: fixed heights (sm 32 / md 40 / lg 44 px), 6 px radius, colours from the Correm tokens;
  // keyboard focus = the global :focus-visible ring (globals.css), no ring on mouse click.
  const baseStyles =
    'font-semibold rounded-cu-sm transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 whitespace-nowrap active:scale-[0.98]';

  const variantStyles: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-brand text-white hover:bg-brand-hover shadow-card',
    secondary:
      'border border-line-strong bg-card text-body hover:bg-subtle shadow-card',
    outline:
      'border border-line-strong bg-card text-body hover:bg-subtle',
    danger:
      'bg-danger-fill text-white hover:bg-danger-hover shadow-card',
    success:
      'bg-success text-white hover:opacity-90 shadow-card',
    gold:
      'bg-gold text-on-gold hover:bg-gold-hover shadow-card',
  };

  const sizeStyles: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-8 px-3 text-sm',
    md: 'h-10 px-4 text-sm',
    lg: 'h-11 px-6 text-base',
  };

  const combinedClass = [
    baseStyles,
    variantStyles[variant],
    sizeStyles[size],
    fullWidth ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const spinnerEl = loading ? (
    <Loader2 className="animate-spin h-4 w-4 flex-shrink-0" aria-hidden="true" />
  ) : null;

  // Render as a Next.js Link when href is supplied
  if (href) {
    return (
      <Link href={href} className={combinedClass}>
        {spinnerEl}
        {children}
      </Link>
    );
  }

  return (
    <button
      className={combinedClass}
      disabled={disabled || loading}
      {...props}
    >
      {spinnerEl}
      {children}
    </button>
  );
}
