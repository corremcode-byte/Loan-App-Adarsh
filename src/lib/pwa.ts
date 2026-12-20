/**
 * Correm installable app (PWA). The browser / installed-app bar colour: the Correm navy, the same value as
 * public/manifest.webmanifest's theme_color. Kept here (not in app/layout.tsx) because components and pages carry no
 * typed hex colours (uiRound3.test.ts); this is a browser setting, not a page colour.
 */
export const PWA_THEME_COLOR = '#283568';
