/**
 * Email OTP crypto: the stored hash of a code, and the signed token that proves
 * an email was verified (POST /api/applications requires it).
 *
 * One secret, OTP_SIGNING_KEY (at least 32 characters), with a separate subkey
 * per use, so a code hash can never be passed off as a token or the other way
 * round. Outside production an unset key falls back to a random per-process
 * key (codes and tokens then stop working after a restart, which is fine for
 * dev); in production it is required.
 */
import crypto from 'crypto';
import { CORREM_ORG_UID } from '@/lib/orgIds';

export const OTP_LENGTH = 6;
/** How long a verified-email token is accepted by POST /api/applications. */
export const EMAIL_TOKEN_TTL_MS = 60 * 60 * 1000;
const TOKEN_PURPOSE = 'los-apply-email';

let devKey: Buffer | null = null;

export class OtpKeyMissingError extends Error {
  constructor() {
    super('OTP_SIGNING_KEY is not set (at least 32 characters).');
  }
}

function rootKey(): Buffer {
  const raw = process.env.OTP_SIGNING_KEY;
  if (raw && raw.length >= 32) return Buffer.from(raw, 'utf8');
  if (process.env.NODE_ENV === 'production') throw new OtpKeyMissingError();
  if (!devKey) {
    devKey = crypto.randomBytes(32);
    console.warn('[otp] OTP_SIGNING_KEY is not set: using a random key for this process (dev only).');
  }
  return devKey;
}

const subkey = (label: string) => crypto.createHmac('sha256', rootKey()).update(label).digest();

/** Lower-cased and trimmed: the form of an email used for codes, limits and tokens. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** A random 6-digit code (leading zeros kept). */
export function generateOtp(): string {
  return String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
}

/** The stored form of a code: HMAC over the email and the code, never the code itself. */
export function hashOtp(email: string, code: string): string {
  return crypto.createHmac('sha256', subkey('los:email-otp-code:v1')).update(`${normalizeEmail(email)}:${code}`).digest('hex');
}

/** Constant-time comparison of a typed code with the stored hash. */
export function otpMatches(email: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(email, code), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// org: the org (uuid) whose apply link the email was verified on (multi-org P5).
interface TokenPayload { v: 1; purpose: string; email: string; org: string; iat: number; exp: number }

const b64url = (buf: Buffer) => buf.toString('base64url');
const tokenSignature = (body: string) => b64url(crypto.createHmac('sha256', subkey('los:email-token:v1')).update(body).digest());

/**
 * A token saying `email` was verified now, on the apply link of org `orgUid`.
 * Format: base64url(JSON).base64url(HMAC).
 */
export function signEmailToken(email: string, now = Date.now(), orgUid: string = CORREM_ORG_UID): string {
  const payload: TokenPayload = { v: 1, purpose: TOKEN_PURPOSE, email: normalizeEmail(email), org: orgUid, iat: now, exp: now + EMAIL_TOKEN_TTL_MS };
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  return `${body}.${tokenSignature(body)}`;
}

export type EmailTokenCheck =
  | { ok: true; email: string; orgUid: string; verifiedAt: Date }
  | { ok: false; reason: 'missing' | 'malformed' | 'bad-signature' | 'expired' };

/** Checks a token's signature, purpose and expiry. */
export function verifyEmailToken(token: unknown, now = Date.now()): EmailTokenCheck {
  if (typeof token !== 'string' || token === '') return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || token.length > 2048) return { ok: false, reason: 'malformed' };
  const [body, sig] = parts;
  const want = Buffer.from(tokenSignature(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { ok: false, reason: 'bad-signature' };
  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (payload?.v !== 1 || payload.purpose !== TOKEN_PURPOSE || typeof payload.email !== 'string' || typeof payload.org !== 'string' || typeof payload.exp !== 'number' || typeof payload.iat !== 'number') {
    return { ok: false, reason: 'malformed' };
  }
  if (now >= payload.exp) return { ok: false, reason: 'expired' };
  return { ok: true, email: payload.email, orgUid: payload.org, verifiedAt: new Date(payload.iat) };
}
