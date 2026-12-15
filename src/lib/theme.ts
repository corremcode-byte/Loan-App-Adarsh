/**
 * LOS light / dark mode (UI round 3), the same way as the LMS: Light or Dark only, default Light (the device
 * setting is not followed), saved in localStorage, and the `dark` class on <html> set before the first paint
 * (THEME_INIT_SCRIPT in app/layout.tsx), so a dark page never flashes white.
 * All colours come from correm-ui-tokens.css (html.dark), so the class is the whole switch.
 */
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'los-theme';

/** Inline script for <head>: runs before the body paints. Kept tiny and dependency-free. */
export const THEME_INIT_SCRIPT = `(function(){try{if(localStorage.getItem('${THEME_STORAGE_KEY}')==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

/** The theme shown now (reads the class the init script set). */
export function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/** Switches the page and saves the choice for the next visit. */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // storage unavailable (private mode): the choice lasts for this page only
  }
}
