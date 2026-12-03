import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import { verifyEmailOtp } from '@/lib/emailOtp';
import { clientIp } from '@/lib/clientIp';
import { otpFailureResponse } from '@/lib/otpResponse';

/**
 * POST /api/otp/email/verify { email, otp } -- checks the code; on success
 * returns { token }, which POST /api/applications requires (as
 * emailVerificationToken) for the same email.
 */
export async function POST(request: Request) {
  let body: { email?: unknown; otp?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body', code: 'INVALID_BODY' }, { status: 400 });
  }
  try {
    await dbConnect();
    const r = await verifyEmailOtp(body?.email, body?.otp, clientIp(request));
    if (!r.ok) return otpFailureResponse(r);
    return NextResponse.json({ success: true, message: 'Email verified.', email: r.email, token: r.token });
  } catch (err) {
    console.error('[otp] verify failed:', err);
    return NextResponse.json({ error: 'Could not check the code. Please try again.', code: 'SERVER_ERROR' }, { status: 500 });
  }
}
