/**
 * The verified-email token POST /api/applications requires (lib/otpCrypto.ts),
 * as the apply form gets it from POST /api/otp/email/verify. Test builders add
 * it for the body's own email; a body that already has an
 * `emailVerificationToken` key (even null) keeps it, for the token tests.
 */
import { signEmailToken } from '@/lib/otpCrypto';

process.env.OTP_SIGNING_KEY ||= 'test-otp-signing-key-0123456789abcdef';

export function withEmailToken<T>(body: T): T {
  if (!body || typeof body !== 'object' || Array.isArray(body) || 'emailVerificationToken' in body) return body;
  const email = (body as Record<string, unknown>).email;
  return { ...body, emailVerificationToken: signEmailToken(typeof email === 'string' ? email : '') };
}
