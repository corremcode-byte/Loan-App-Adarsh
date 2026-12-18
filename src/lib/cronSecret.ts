import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { suiteEnabled } from '@/lib/suite/config';

/**
 * The only protection the LOS integration routes have (LOS has no admin users):
 * the x-cron-secret header must equal CRM_RETRY_CRON_SECRET (at least 32
 * characters), compared in constant time. Without that variable the routes are
 * off (503). Returns a response to send back, or null when the caller may proceed.
 */
const MIN_SECRET_LENGTH = 32;

export function checkCronSecret(request: Request): NextResponse | null {
  // Suite mode: no shared-secret back doors (owner, 18 Dec: old admin/superadmin access off). The CRM retry runs inside
  // LOS (lib/crmRetryScheduler.ts). LOS_OPS_ROUTES=1 turns these routes on again for a planned check.
  if (suiteEnabled() && process.env.LOS_OPS_ROUTES !== '1') return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const expected = process.env.CRM_RETRY_CRON_SECRET || '';
  if (expected.length < MIN_SECRET_LENGTH) {
    return NextResponse.json({ error: 'CRM integration routes are not configured' }, { status: 503 });
  }
  const provided = request.headers.get('x-cron-secret') || '';
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (!provided || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: 'Invalid or missing x-cron-secret' }, { status: 401 });
  }
  return null;
}
