'use client';

import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-react';

/**
 * The shared Correm toast (UI round 3, tokens v1.4 `.cu-toast*`): top-right, 4 s with a countdown bar,
 * paused while the pointer is on it, X to close, newest on top.
 * Use: `toast.error('Failed to submit application. Please try again.')`; <ToastRegion /> is in app/layout.tsx.
 */
export const TOAST_MS = 4000;

type ToastTone = 'success' | 'error' | 'info' | 'warning';
interface ToastItem { id: number; tone: ToastTone; text: string }

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getSnapshot = () => items;
const EMPTY: ToastItem[] = [];
const getServerSnapshot = () => EMPTY;

function push(tone: ToastTone, text: string): number {
  const id = nextId++;
  items = [{ id, tone, text }, ...items];
  emit();
  return id;
}

export function dismissToast(id: number): void {
  items = items.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  success: (text: string) => push('success', text),
  error: (text: string) => push('error', text),
  info: (text: string) => push('info', text),
  warning: (text: string) => push('warning', text),
};

const ICONS = { success: CheckCircle2, error: XCircle, info: Info, warning: TriangleAlert } as const;

function Toast({ item }: { item: ToastItem }) {
  const remaining = useRef(TOAST_MS);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const start = () => {
    if (timer.current) clearTimeout(timer.current);
    startedAt.current = Date.now();
    timer.current = setTimeout(() => dismissToast(item.id), remaining.current);
  };
  const pause = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
  };

  useEffect(() => {
    start();
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per toast, started once
  }, []);

  const Icon = ICONS[item.tone];
  return (
    <div
      className="cu-toast"
      data-tone={item.tone}
      role={item.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={pause}
      onMouseLeave={start}
    >
      <span className="cu-toast-icon"><Icon className="h-4 w-4" aria-hidden="true" /></span>
      <div className="cu-toast-text">{item.text}</div>
      <button type="button" className="cu-toast-close" aria-label="Close" onClick={() => dismissToast(item.id)}>
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span className="cu-toast-bar" aria-hidden="true" />
    </div>
  );
}

/** The one toast region of the page (top-right corner). */
export function ToastRegion() {
  const list = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return (
    <div className="cu-toast-region" aria-live="polite">
      {list.map((item) => <Toast key={item.id} item={item} />)}
    </div>
  );
}
