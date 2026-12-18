/**
 * Suite signatures (byte-compatible with correm-platform backend/shared/suite/suiteClient.ts and the directory's
 * org-delete calls; same as Finvaya's backend/app/suite/signing.py):
 *
 *   App -> suite:  x-suite-app: <appId>:<ms>:hmac(secret, appId \n ms \n METHOD \n path(+query) \n sha256(body))
 *   Suite -> app:  x-suite-signature: suite:<ms>:hmac(secret, "suite" \n ms \n METHOD \n path(+query) \n sha256(body))
 * A suite signature more than 5 minutes old or ahead is refused.
 */
import crypto from 'crypto';

export const MAX_SKEW_MS = 5 * 60_000;

export const sha256Hex = (data: string | Uint8Array): string => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (secret: string, message: string) => crypto.createHmac('sha256', secret).update(message).digest('hex');

export function signAppCall(secret: string, appId: string, method: string, path: string, body: string | Uint8Array = '', ts = Date.now()): string {
  return `${appId}:${ts}:${hmac(secret, [appId, String(ts), method.toUpperCase(), path, sha256Hex(body)].join('\n'))}`;
}

/** What the suite sends (the tests use it to play the suite). */
export function signSuiteCall(secret: string, method: string, path: string, body: string | Uint8Array = '', ts = Date.now()): string {
  return `suite:${ts}:${hmac(secret, ['suite', String(ts), method.toUpperCase(), path, sha256Hex(body)].join('\n'))}`;
}

export function verifySuiteCall(secret: string | null | undefined, header: string | null | undefined, method: string, path: string, body: Uint8Array, now = Date.now()): boolean {
  if (!secret || !header) return false;
  const parts = header.split(':');
  if (parts.length !== 3) return false;
  const [who, ts, sig] = parts;
  if (who !== 'suite' || !/^\d{1,16}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (Math.abs(now - Number(ts)) > MAX_SKEW_MS) return false;
  const want = Buffer.from(hmac(secret, ['suite', ts, method.toUpperCase(), path, sha256Hex(body)].join('\n')));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
