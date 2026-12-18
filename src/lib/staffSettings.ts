/**
 * Pure helpers for the staff settings page (/staff, components/staff/*). No database, no env, no Node-only modules:
 * they run in the browser. The server keeps the final say (PUT /api/suite/org and /api/suite/org/logo); these only
 * give the person an early, plain-English answer. The rules are pinned to the server's by tests
 * (src/__tests__/staffSettings.test.ts): slug = lib/orgs.ts isOrgSlug + lib/suite/provision.ts RESERVED_SLUGS,
 * logo = lib/orgLogo.ts MAX_LOGO_BYTES + sniffLogo.
 */

export const SLUG_MIN = 3;
export const SLUG_MAX = 40;

/** Paths that are LOS pages, never an org's link name (the same list as lib/suite/provision.ts RESERVED_SLUGS). */
export const RESERVED_LINK_NAMES: readonly string[] = ['api', 'apply', 'emi-calculator', 'thank-you', 'staff', 'admin', 'login', 'logout', 'settings', 'suite', '_next'];

/**
 * What is wrong with a link name, in plain words, or null when it is fine. The same rule as the server:
 * 3-40 characters, a-z, 0-9 and single hyphens, not starting or ending with a hyphen, not a reserved word.
 * (The home organisation's own slug is also refused by the server; the browser does not know it.)
 */
export function linkNameProblem(raw: string): string | null {
  const s = raw;
  if (!s) return 'Enter a link name.';
  const bad = Array.from(new Set(s.replace(/[a-z0-9-]/g, '').split(''))).map((c) => (c === ' ' ? 'space' : `"${c}"`));
  if (bad.length) return `Use only small letters a-z, numbers 0-9 and hyphens (-). Not allowed: ${bad.slice(0, 5).join(', ')}.`;
  if (s.length < SLUG_MIN) return `Use at least ${SLUG_MIN} characters.`;
  if (s.length > SLUG_MAX) return `Use at most ${SLUG_MAX} characters.`;
  if (s.startsWith('-') || s.endsWith('-')) return 'The link name cannot start or end with a hyphen.';
  if (s.includes('--')) return 'Use single hyphens only (not "--").';
  if (RESERVED_LINK_NAMES.includes(s)) return `"${s}" is a reserved word. Please choose another name.`;
  return null;
}

/** What the box should hold while typing: lower case, spaces become hyphens (the server lower-cases too). */
export const tidyLinkName = (raw: string): string => raw.toLowerCase().replace(/\s/g, '-');

/** The address of the public site the link lives on ("https://los.example.com"), from the org's current link. */
export function linkOrigin(link: string): string {
  try {
    return new URL(link).origin;
  } catch {
    return '';
  }
}

/** The public link the org would have with this link name (what the server builds for a non-home org). */
export function previewLink(currentLink: string, linkName: string): string {
  return `${linkOrigin(currentLink)}/${linkName}`;
}

/** The borrower-facing state of the link. */
export type LinkState = 'open' | 'closed' | 'los-off';
export function linkState(org: { publicLink: boolean; losOn: boolean }): LinkState {
  if (!org.losOn) return 'los-off';
  return org.publicLink ? 'open' : 'closed';
}

/** The download name of the QR code picture. */
export const qrFileName = (linkName: string): string => `loan-application-qr-${linkName || 'link'}.png`;

// ── Company logo ──────────────────────────────────────────────────────────────

export const LOGO_MAX_BYTES = 200 * 1024;
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** "180 KB", "1.4 MB" */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** The image type from the first bytes (PNG, JPEG or WEBP), or null. Same check as the server (lib/orgLogo.ts). */
export function sniffImage(b: Uint8Array): (typeof LOGO_TYPES)[number] | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  const ascii = (from: number, to: number) => String.fromCharCode(...Array.from(b.subarray(from, to)));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** What is wrong with a chosen logo file (name, size and type the browser reports), or null. */
export function logoFileProblem(f: { size: number; type: string }): string | null {
  if (f.type && !(LOGO_TYPES as readonly string[]).includes(f.type)) {
    return f.type === 'image/svg+xml'
      ? 'SVG files are not accepted. Please use a PNG, JPG or WEBP image.'
      : 'This file type is not accepted. Please use a PNG, JPG or WEBP image.';
  }
  if (f.size === 0) return 'This file is empty. Please choose another image.';
  if (f.size > LOGO_MAX_BYTES) return `This image is ${formatBytes(f.size)}. The logo must be ${formatBytes(LOGO_MAX_BYTES)} or smaller.`;
  return null;
}
