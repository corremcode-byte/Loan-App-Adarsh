/**
 * One look for every LOS form field (UI round 3, Correm tokens v1.4): 40 px controls, 6 px radius,
 * --cu-border-strong border on --cu-surface, a 2 px accent ring on focus, one label style (14 px medium
 * --cu-text-body) with a red * for required fields, and --cu-danger-text messages.
 */
export const FIELD_LABEL = 'block text-sm font-medium text-body mb-1.5';
export const REQUIRED_MARK = 'text-danger ml-1';
export const FIELD_ERROR = 'mt-1.5 text-xs font-medium text-danger-text';
export const FIELD_HELPER = 'mt-1.5 text-xs text-muted';

/** Classes of an input / select box (height 40 px); `error` and `disabled` change border and fill. */
export function controlClass({ error, disabled }: { error?: boolean; disabled?: boolean } = {}): string {
  return [
    'w-full h-10 px-3 text-sm rounded-cu-sm border transition-colors duration-150',
    'focus:outline-none focus:ring-2 placeholder:text-faint',
    error
      ? 'border-danger focus:ring-danger/30 focus:border-danger'
      : 'border-line-strong hover:border-faint focus:ring-accent focus:border-transparent',
    disabled ? 'bg-raised text-faint cursor-not-allowed' : 'bg-card text-foreground',
  ].join(' ');
}
