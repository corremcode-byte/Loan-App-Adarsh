/**
 * The org's logo, from the Correm Console (its lib/logos.ts). The Console sends it with the org (PUT
 * /api/internal/console/orgs/:id) as `logo: { mime, sha256, data (base64) }`, or `logo: null` when the org has none.
 * An older Console sends no `logo` key at all: then LOS keeps what it has.
 *
 * LOS checks it again (same rules as the Console): PNG, JPEG or WEBP by the first bytes, at most 200 KB, the sha256
 * must match. It is stored in the org's record (models/Org.ts) and served by GET /api/org-logo/<slug> only while the
 * org is open (active + LOS on), so a disabled org's logo is not shown anywhere.
 */
import crypto from 'crypto';

export const MAX_LOGO_BYTES = 200 * 1024;
export const LOGO_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type LogoMime = (typeof LOGO_MIMES)[number];

export interface OrgLogo { mime: LogoMime; sha256: string; data: Buffer; size: number }

/** The image type from the first bytes, or null when it is not PNG, JPEG or WEBP. */
export function sniffLogo(b: Uint8Array): LogoMime | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && Buffer.from(b.subarray(0, 4)).toString('latin1') === 'RIFF' && Buffer.from(b.subarray(8, 12)).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export type ParsedLogo = { ok: true; logo: OrgLogo | null | undefined } | { ok: false; message: string };

/** The `logo` of a Console PUT: undefined = keep the stored one, null = remove it, else a checked logo. */
export function parseConsoleLogo(v: unknown): ParsedLogo {
  if (v === undefined) return { ok: true, logo: undefined };
  if (v === null) return { ok: true, logo: null };
  if (typeof v !== 'object' || Array.isArray(v)) return { ok: false, message: 'logo must be an object or null.' };
  const l = v as Record<string, unknown>;
  if (!LOGO_MIMES.includes(l.mime as LogoMime)) return { ok: false, message: 'logo.mime must be image/png, image/jpeg or image/webp.' };
  if (typeof l.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(l.sha256)) return { ok: false, message: 'logo.sha256 is invalid.' };
  if (typeof l.data !== 'string' || !l.data || l.data.length > Math.ceil(MAX_LOGO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(l.data)) {
    return { ok: false, message: 'logo.data must be base64 of at most 200 KB.' };
  }
  const data = Buffer.from(l.data, 'base64');
  if (!data.length || data.length > MAX_LOGO_BYTES) return { ok: false, message: 'logo.data must be base64 of at most 200 KB.' };
  if (sniffLogo(data) !== l.mime) return { ok: false, message: 'logo.data is not a ' + String(l.mime) + ' image.' };
  if (crypto.createHash('sha256').update(data).digest('hex') !== l.sha256) return { ok: false, message: 'logo.sha256 does not match the data.' };
  return { ok: true, logo: { mime: l.mime as LogoMime, sha256: l.sha256, data, size: data.length } };
}

/** The public URL of an org's logo (?v= changes with the logo, so it can be cached for long); null = no logo. */
export const orgLogoUrl = (slug: string, sha256: string | null | undefined): string | null =>
  sha256 ? `/api/org-logo/${slug}?v=${sha256.slice(0, 16)}` : null;
