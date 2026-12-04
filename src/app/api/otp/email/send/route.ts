import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import { sendEmailOtp } from '@/lib/emailOtp';
import { otpFailureResponse } from '@/lib/otpResponse';
import { clientIp } from '@/lib/clientIp';
import { OtpKeyMissingError } from '@/lib/otpCrypto';
import { resolveApplyOrg } from '@/lib/orgs';

/**
 * POST /api/otp/email/send { email, orgSlug? } -- emails a 6-digit code (lib/emailOtp.ts).
 * Only for an org that takes applications (orgSlug from /<slug>/apply; none = the default org).
 */
export async function POST(request: Request) {
  let body: { email?: unknown; orgSlug?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body', code: 'INVALID_BODY' }, { status: 400 });
  }
  try {
    await dbConnect();
    const applyOrg = await resolveApplyOrg(body?.orgSlug);
    if (!applyOrg.ok) return NextResponse.json({ error: applyOrg.error, code: applyOrg.code }, { status: applyOrg.status });
    const r = await sendEmailOtp(body?.email, clientIp(request));
    if (!r.ok) return otpFailureResponse(r);
    return NextResponse.json({
      success: true,
      message: r.deliveredToConsole ? 'Code sent (dev: printed in the server console).' : 'We have emailed you a 6-digit code.',
      resendAfterSeconds: r.resendAfterSeconds,
      expiresInSeconds: r.expiresInSeconds,
    });
  } catch (err) {
    if (err instanceof OtpKeyMissingError) console.error('[otp]', err.message);
    else console.error('[otp] send failed:', err);
    return NextResponse.json({ error: 'Could not send the code. Please try again.', code: 'SERVER_ERROR' }, { status: 500 });
  }
}
