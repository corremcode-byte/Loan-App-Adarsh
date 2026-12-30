import { NextResponse, type NextRequest } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Org from '@/models/Org';
import { orgBasePath } from '@/lib/homeOrg';
import { requireStaff } from '@/lib/suite/http';
import { slugAllowed } from '@/lib/suite/provision';
import { suiteConfig } from '@/lib/suite/config';

const publicUrl = () => suiteConfig()?.publicUrl ?? '';

export const dynamic = 'force-dynamic';

/**
 * The org's LOS settings, which the Correm Console used to push (suite mode only):
 *   GET  /api/suite/org   any staff member of the org: name, slug, public link and whether it is on
 *   PUT  /api/suite/org   org admins: { slug?, publicLink?: boolean }  (X-App-Request: 1)
 * Always the signed-in person's own org (the session's orgUid): there is no org id in the request.
 * The logo: /api/suite/org/logo.
 */
async function view(orgUid: string, base: string) {
  await dbConnect();
  const o = await Org.findById(orgUid, { slug: 1, name: 1, status: 1, apps: 1, suiteDeletedAt: 1, orgSuspended: 1, 'logo.sha256': 1 }).lean();
  if (!o || o.suiteDeletedAt) return null;
  return {
    name: o.name, slug: o.slug, publicLink: o.status === 'active', losOn: !!o.apps?.los && !o.orgSuspended,
    link: `${base}${orgBasePath(o.slug) || '/'}`, hasLogo: !!o.logo?.sha256,
    logoPreview: o.logo?.sha256 ? `/api/suite/org/logo?v=${o.logo.sha256.slice(0, 16)}` : null,
  };
}

export async function GET(request: NextRequest) {
  const gate = await requireStaff(request);
  if (!gate.ok) return gate.response;
  const v = await view(gate.value.orgUid, publicUrl());
  return v ? NextResponse.json({ org: v, role: gate.value.role }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

export async function PUT(request: NextRequest) {
  const gate = await requireStaff(request, { write: true, admin: true });
  if (!gate.ok) return gate.response;
  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 422 });
  }
  const set: Record<string, unknown> = {};
  if (body.slug !== undefined) {
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!slugAllowed(slug)) return NextResponse.json({ error: 'Link name: 3-40 characters, a-z, 0-9 and single hyphens (some words are reserved).' }, { status: 422 });
    set.slug = slug;
  }
  if (body.publicLink !== undefined) {
    if (typeof body.publicLink !== 'boolean') return NextResponse.json({ error: 'publicLink must be true or false' }, { status: 422 });
    set.status = body.publicLink ? 'active' : 'disabled';
  }
  if (!Object.keys(set).length) return NextResponse.json({ error: 'Nothing to change' }, { status: 422 });
  await dbConnect();
  if (set.slug && (await Org.exists({ slug: set.slug, _id: { $ne: gate.value.orgUid } }))) {
    return NextResponse.json({ error: 'Another organisation already uses this link name.' }, { status: 409 });
  }
  const r = await Org.updateOne({ _id: gate.value.orgUid, suiteDeletedAt: { $exists: false } }, { $set: set }, { runValidators: true });
  if (!r.matchedCount) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  console.log(`[suite] org settings changed by suite user ${gate.value.suiteUserId}: ${Object.keys(set).join(', ')}`);
  return NextResponse.json({ org: await view(gate.value.orgUid, publicUrl()) });
}
