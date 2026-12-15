'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { applyTheme, currentTheme, type Theme } from '@/lib/theme';

/** Follows the `dark` class on <html> (set by the pre-paint script or by this button). */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}
const serverTheme = (): Theme => 'light';

/**
 * Light / Dark switch of the LOS header (UI round 3). LOS has no profile menu, so it is a 36 px icon button
 * (Moon in light, Sun in dark); `row` = a full-width row with a label, for the mobile menu panel.
 */
export default function ThemeToggle({ variant = 'icon', onToggle }: { variant?: 'icon' | 'row'; onToggle?: () => void }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, serverTheme);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? 'Dark mode' : 'Light mode';
  const Icon = theme === 'dark' ? Sun : Moon;
  const toggle = () => {
    applyTheme(next);
    onToggle?.();
  };

  if (variant === 'row') {
    return (
      <button
        type="button"
        onClick={toggle}
        className="flex h-10 w-full items-center gap-3 rounded-cu-sm px-3 text-sm font-medium text-body transition-colors hover:bg-subtle hover:text-foreground"
        data-testid="theme-toggle"
      >
        <Icon className="h-5 w-5 text-muted" aria-hidden="true" />
        {label}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} mode`}
      title={label}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-cu text-muted transition-colors hover:bg-subtle hover:text-foreground"
      data-testid="theme-toggle"
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}
