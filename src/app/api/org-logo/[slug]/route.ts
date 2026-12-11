import dbConnect from '@/lib/mongodb';
import Org, { type IOrg } from '@/models/Org';
import { isOrgSlug, publicOrgPage } from '@/lib/orgs';

/**
 * GET /api/org-logo/<slug>[?v=<first 16 hex of its sha256>] -- the org's logo for the header of its public pages
 * (lib/orgLogo.ts). Only while the org is open (active + LOS on): a disabled org, LOS off, an unknown slug or no logo
 * all answer the same 404. With a matching ?v= it may be cached for a year (a new logo gets a new v).
 */
export const dynamic = 'force-dynamic';

const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug.toLowerCase();
  if (!isOrgSlug(slug)) return notFound();
  try {
    const page = await publicOrgPage(slug);
    if (page.state !== 'open') return notFound();
    await dbConnect();
    const org = await Org.findById(page.org.orgUid).select('logo').lean<Pick<IOrg, 'logo'>>();
    const logo = org?.logo;
    if (!logo?.data) return notFound();
    const bytes = Buffer.isBuffer(logo.data) ? logo.data : Buffer.from((logo.data as unknown as { buffer: Uint8Array }).buffer);
    const v = new URL(request.url).searchParams.get('v');
    const pinned = !!v && logo.sha256.startsWith(v) && v.length >= 8;
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': logo.mime,
        'Content-Length': String(bytes.length),
        'Cache-Control': pinned ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Content-Disposition': 'inline',
      },
    });
  } catch (err) {
    console.error('[los] org logo not available:', err instanceof Error ? err.message : err);
    return notFound();
  }
}
