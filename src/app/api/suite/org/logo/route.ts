import crypto from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Org from '@/models/Org';
import { MAX_LOGO_BYTES, sniffLogo } from '@/lib/orgLogo';
import { requireStaff } from '@/lib/suite/http';

export const dynamic = 'force-dynamic';

/**
 * The org's logo, managed by its admin in LOS (suite mode; it used to come from the Correm Console). Same rules as the
 * Console: PNG, JPEG or WEBP by the first bytes (never SVG), at most 200 KB.
 *   GET    /api/suite/org/logo   any staff member of the org: the image (a preview, also while the public link is off)
 *   PUT    /api/suite/org/logo   org admins, X-App-Request: 1, body = the image bytes
 *   DELETE /api/suite/org/logo   org admins, X-App-Request: 1
 * The public pages keep serving it at /api/org-logo/<slug> only while the org is open.
 */
export async function GET(request: NextRequest) {
  const gate = await requireStaff(request);
  if (!gate.ok) return gate.response;
  await dbConnect();
  const o = await Org.findById(gate.value.orgUid, { logo: 1, suiteDeletedAt: 1 }).lean();
  if (!o?.logo || o.suiteDeletedAt) return NextResponse.json({ error: 'No logo' }, { status: 404 });
  // A lean read gives the BSON Binary, not a Buffer (as in /api/org-logo).
  const bytes = Buffer.isBuffer(o.logo.data) ? o.logo.data : Buffer.from((o.logo.data as unknown as { buffer: Uint8Array }).buffer);
  return new NextResponse(new Uint8Array(bytes), {
    headers: { 'content-type': o.logo.mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
  });
}

export async function PUT(request: NextRequest) {
  const gate = await requireStaff(request, { write: true, admin: true });
  if (!gate.ok) return gate.response;
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_LOGO_BYTES) return NextResponse.json({ error: 'The logo must be at most 200 KB.' }, { status: 413 });
  const data = Buffer.from(await request.arrayBuffer());
  if (!data.length) return NextResponse.json({ error: 'No image was sent.' }, { status: 422 });
  if (data.length > MAX_LOGO_BYTES) return NextResponse.json({ error: 'The logo must be at most 200 KB.' }, { status: 413 });
  const mime = sniffLogo(data);
  if (!mime) return NextResponse.json({ error: 'The logo must be a PNG, JPEG or WEBP image.' }, { status: 422 });
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  await dbConnect();
  const r = await Org.updateOne(
    { _id: gate.value.orgUid, suiteDeletedAt: { $exists: false } },
    { $set: { logo: { mime, sha256, data, size: data.length } } },
    { runValidators: true },
  );
  if (!r.matchedCount) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  console.log(`[suite] org logo set by suite user ${gate.value.suiteUserId} (${mime}, ${data.length} bytes)`);
  return NextResponse.json({ logo: { mime, size: data.length, version: sha256.slice(0, 16) } });
}

export async function DELETE(request: NextRequest) {
  const gate = await requireStaff(request, { write: true, admin: true });
  if (!gate.ok) return gate.response;
  await dbConnect();
  const r = await Org.updateOne({ _id: gate.value.orgUid, suiteDeletedAt: { $exists: false } }, { $unset: { logo: 1 } });
  if (!r.matchedCount) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  console.log(`[suite] org logo removed by suite user ${gate.value.suiteUserId}`);
  return NextResponse.json({ logo: null });
}
