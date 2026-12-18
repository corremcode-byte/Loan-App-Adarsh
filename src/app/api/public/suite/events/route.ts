import { NextResponse } from 'next/server';
import { requireSuiteSignature } from '@/lib/suite/http';
import { ensureOrg, setLosOn } from '@/lib/suite/provision';
import { endForOrg, endForUser, endForUserInOrg } from '@/lib/suite/sessions';
import { suiteReady } from '@/lib/suite/store';

/**
 * POST /api/public/suite/events -- signed deliveries from the suite (suite mode only):
 *   seat.revoked {org_id, user_id}      ends that person's LOS sessions in that org
 *   user.signed_out / user.disabled     ends all of that person's LOS sessions
 *   tenant.provisioned / tenant.resumed the org has LOS (again): its LOS org is created if needed and LOS turned on
 *                                       (the public link itself stays as the org admin set it)
 *   tenant.suspended / tenant.deleted   LOS off for the org (its public link shows "not active") and its sessions end.
 *                                       Data is removed only by the operator console's permanent delete (backup first).
 * Anything else: 204, ignored.
 */
const id = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };

export async function POST(request: Request) {
  const gate = await requireSuiteSignature(request);
  if (!gate.ok) return gate.response;
  let e: { type?: unknown; org_id?: unknown; data?: Record<string, unknown> };
  try {
    e = JSON.parse(gate.value.toString('utf8'));
  } catch {
    return NextResponse.json({ error: 'Bad event' }, { status: 400 });
  }
  if (!(await suiteReady())) return NextResponse.json({ error: 'Try again later' }, { status: 503 });
  const data = e.data ?? {};
  const org = id(e.org_id);
  try {
    switch (e.type) {
      case 'seat.revoked': { const o = id(data.org_id), u = id(data.user_id); if (o && u) await endForUserInOrg(o, u); break; }
      case 'user.signed_out':
      case 'user.disabled': { const u = id(data.user_id); if (u) await endForUser(u); break; }
      case 'tenant.provisioned':
      case 'tenant.resumed':
        if (org) { await ensureOrg(org, typeof data.org_name === 'string' ? data.org_name : ''); await setLosOn(org, true); }
        break;
      case 'tenant.suspended':
      case 'tenant.deleted':
        if (org) { await setLosOn(org, false); await endForOrg(org); }
        break;
      default:
        break;
    }
  } catch (err) {
    // A store being down must not turn into endless redeliveries of a 500; a refused provisioning (deleted org) is final.
    if ((err as { status?: number }).status === 410) return new NextResponse(null, { status: 204 });
    console.error(`[suite] event ${String(e.type)} not applied:`, err instanceof Error ? err.name : 'error');
    return NextResponse.json({ error: 'Try again later' }, { status: 503 });
  }
  return new NextResponse(null, { status: 204 });
}
