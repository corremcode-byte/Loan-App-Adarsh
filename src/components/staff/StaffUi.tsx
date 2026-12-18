'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertTriangle, Info, X } from 'lucide-react';
import Button from '@/components/ui/Button';

/**
 * Small building blocks of the staff pages (Correm UI tokens v1.4: .cu-badge, .cu-backdrop, focus ring).
 */

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/** The one status badge of the staff pages: coloured text on a light tint, with a dot so it never relies on colour alone. */
export function StatusBadge({ tone, children, testId }: { tone: BadgeTone; children: ReactNode; testId?: string }) {
  return (
    <span className="cu-badge" data-tone={tone} data-testid={testId}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

/** A settings section: a card with a title, 1-2 lines saying what it is for, and its content. */
export function SettingsSection({ id, title, description, action, children }: {
  id: string; title: string; description: ReactNode; action?: ReactNode; children: ReactNode;
}) {
  const titleId = `${id}-title`;
  return (
    <section id={id} aria-labelledby={titleId} className="scroll-mt-24 rounded-cu border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 id={titleId} className="text-base font-semibold text-foreground">{title}</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">{description}</p>
        </div>
        {action}
      </div>
      <div className="space-y-4 px-5 py-5">{children}</div>
    </section>
  );
}

/** A short line under a button or field that says what it does. */
export function Hint({ id, children }: { id?: string; children: ReactNode }) {
  return <p id={id} className="text-xs leading-5 text-muted">{children}</p>;
}

/** A tinted note (info / warning) inside a section. */
export function Note({ tone = 'info', children }: { tone?: 'info' | 'warning'; children: ReactNode }) {
  const Icon = tone === 'warning' ? AlertTriangle : Info;
  const colours = tone === 'warning' ? 'bg-warning-bg text-warning-text' : 'bg-info-bg text-info-text';
  return (
    <div className={`flex items-start gap-2 rounded-cu-sm px-3 py-2.5 text-sm ${colours}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * A confirm popup (native <dialog>: focus stays inside, Esc closes, focus goes back to the button that opened it).
 * The Cancel button has the first focus, so Enter never confirms a risky change by accident.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, tone = 'primary', busy, onConfirm, onCancel }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; tone?: 'primary' | 'danger'; busy?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      cancelRef.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }}
      onClick={(e) => { if (e.target === ref.current && !busy) onCancel(); }}
      className="cu-dialog m-auto w-[min(28rem,calc(100vw-2rem))] rounded-cu-lg border border-line bg-card p-0 text-foreground shadow-popover"
    >
      <div className="flex items-start gap-3 px-5 pt-5">
        {tone === 'danger' && (
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-danger-bg text-danger-text">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
        <h2 id={titleId} className="min-w-0 flex-1 pt-1 text-base font-semibold">{title}</h2>
        <button type="button" aria-label="Close" onClick={onCancel} disabled={busy}
          className="inline-flex h-8 w-8 items-center justify-center rounded-cu-sm text-muted hover:bg-subtle hover:text-foreground">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div id={bodyId} className="space-y-2 px-5 pb-5 pt-3 text-sm text-body">{children}</div>
      <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end">
        <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy}
          className="inline-flex h-10 items-center justify-center rounded-cu-sm border border-line-strong bg-card px-4 text-sm font-semibold text-body hover:bg-subtle disabled:opacity-50">
          Cancel
        </button>
        {/* Dark mode: a tinted danger button (white on the light dark-mode red would be hard to read). */}
        <Button type="button" variant={tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}
          className={tone === 'danger' ? 'dark:border dark:border-danger dark:bg-danger-bg dark:text-danger-text' : ''}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}

/** Loading / failed state of the page's main data, in plain words, with a Retry button. */
export function LoadState({ error, signedOut, onRetry }: { error: string | null; signedOut?: boolean; onRetry: () => void }) {
  if (signedOut) {
    return (
      <div role="alert" className="rounded-cu border border-line bg-card p-6 text-center shadow-card">
        <p className="font-semibold text-foreground">Your session has ended</p>
        <p className="mt-1 text-sm text-muted">Please sign in again to see your settings.</p>
        {/* A full-page navigation to an API redirect (to the suite), not a page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/api/auth/sso/start" className="mt-4 inline-flex h-10 items-center rounded-cu-sm bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover">
          Sign in again
        </a>
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-cu border border-line bg-card p-6 text-center shadow-card">
        <p className="font-semibold text-foreground">We could not load your settings</p>
        <p className="mt-1 text-sm text-muted">{error}</p>
        <div className="mt-4"><Button type="button" variant="secondary" onClick={onRetry}>Try again</Button></div>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite" className="space-y-4" data-testid="settings-loading">
      <span className="sr-only">Loading your settings…</span>
      {[0, 1].map((i) => (
        <div key={i} className="animate-pulse rounded-cu border border-line bg-card p-5 shadow-card" aria-hidden="true">
          <div className="h-4 w-48 rounded bg-subtle" />
          <div className="mt-3 h-3 w-72 max-w-full rounded bg-subtle" />
          <div className="mt-6 h-10 w-full rounded bg-subtle" />
        </div>
      ))}
    </div>
  );
}
