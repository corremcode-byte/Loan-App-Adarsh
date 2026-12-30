import { NextResponse } from 'next/server';
import { suiteEnabled } from '@/lib/suite/config';
import { checkConsoleSignature, isOrgUid, parseConsoleOrg, upsertConsoleOrg } from '@/lib/consoleLink';

/**
 * PUT /api/internal/console/orgs/:id -- the Correm Console stores an org in
 * LOS (lib/consoleLink.ts). Signed by the Console; never called by a browser.
 */
// 512 KB: the org with its logo (lib/orgLogo.ts: max 200 KB, about 270 KB as base64).
const MAX_BODY = 512 * 1024;

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Suite mode: orgs come from the suite, the Correm Console is shut down; this route is gone.
  if (suiteEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: 'Body too large' }, { status: 413 });
  const signed = checkConsoleSignature(request, raw);
  if (!signed.ok) return NextResponse.json({ error: signed.message }, { status: signed.status });

  const { id } = await params;
  if (!isOrgUid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 422 });
  }
  if (body && typeof body === 'object' && 'id' in body && (body as { id: unknown }).id !== id) {
    return NextResponse.json({ error: 'id does not match the path' }, { status: 422 });
  }
  const parsed = parseConsoleOrg(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: 422 });
  try {
    const r = await upsertConsoleOrg(id.toLowerCase(), parsed.org);
    if (!r.ok) return NextResponse.json({ error: r.message, code: r.code }, { status: r.status });
    console.log(`[console] org ${id} ${r.outcome}; LOS ${r.los}`);
    return NextResponse.json({ success: true, outcome: r.outcome, los: r.los });
  } catch (err) {
    console.error('[console] org upsert failed:', err);
    return NextResponse.json({ error: 'Could not store the org' }, { status: 500 });
  }
}
