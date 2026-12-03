import { NextResponse } from 'next/server';
import type { OtpFailure } from '@/lib/emailOtp';

/** The JSON answer for a refused OTP request, with Retry-After when there is a wait. */
export function otpFailureResponse(r: OtpFailure) {
  return NextResponse.json(
    { error: r.error, code: r.code, ...(r.retryAfterSeconds ? { retryAfterSeconds: r.retryAfterSeconds } : {}) },
    { status: r.status, headers: r.retryAfterSeconds ? { 'Retry-After': String(r.retryAfterSeconds) } : undefined }
  );
}
