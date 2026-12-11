/**
 * Org logo from the Console (lib/orgLogo.ts): the signed PUT stores it (checked again: type by first bytes, 200 KB,
 * sha256), `logo: null` removes it, no `logo` key keeps it; GET /api/org-logo/<slug> serves it only while the org is
 * open; the header shows "| <logo> <name>"; the "not active" page never shows it.
 * On a throwaway in-memory MongoDB.
 */
import crypto from 'crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';
import { MAX_LOGO_BYTES, orgLogoUrl, parseConsoleLogo, sniffLogo } from '@/lib/orgLogo';
import SiteHeader from '@/components/layout/SiteHeader';
import OrgLinkInactive from '@/components/apply/OrgLinkInactive';

jest.setTimeout(180_000);
jest.mock('next/navigation', () => ({ usePathname: () => '/' }));

const SECRET = crypto.randomBytes(32).toString('hex');
const ORG = crypto.randomUUID();
const SLUG = `logo-${crypto.randomBytes(3).toString('hex')}`;

const PNG = (extra = 0) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(24 + extra).fill(5)]);
const WEBP = Buffer.from([...Buffer.from('RIFF'), 1, 0, 0, 0, ...Buffer.from('WEBP'), 3, 3]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const logoOf = (b: Buffer, mime = 'image/png') => ({ mime, sha256: sha(b), data: b.toString('base64') });

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
type LogoHandler = (req: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
let putOrg: Handler;
let getLogo: LogoHandler;
let orgs: typeof import('@/lib/orgs');

const sign = (ts: string, path: string, body: string) => crypto.createHmac('sha256', SECRET)
  .update(`${ts}\nPUT\n${path}\n${crypto.createHash('sha256').update(body).digest('hex')}`).digest('hex');
async function put(payload: Record<string, unknown>, rawBody?: string) {
  const path = `/api/internal/console/orgs/${ORG}`;
  const body = rawBody ?? JSON.stringify(payload);
  const ts = String(Date.now());
  const res = await putOrg(new Request(`http://localhost${path}`, {
    method: 'PUT', headers: { 'content-type': 'application/json', 'x-console-timestamp': ts, 'x-console-signature': sign(ts, path, body) }, body,
  }), { params: Promise.resolve({ id: ORG }) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const org = (patch: Record<string, unknown> = {}) => ({
  id: ORG, slug: SLUG, name: 'Logo Lender', status: 'active', apps: { los: true, crm: false, lms: false }, limits: {}, ...patch,
});
const fetchLogo = async (slug = SLUG, v?: string) => {
  const res = await getLogo(new Request(`http://localhost/api/org-logo/${slug}${v ? `?v=${v}` : ''}`), { params: Promise.resolve({ slug }) });
  return { res, bytes: Buffer.from(await res.arrayBuffer()) };
};

beforeAll(async () => {
  process.env.CONSOLE_SECRET = SECRET;
  delete process.env.DEFAULT_ORG_SLUG;
  delete process.env.HOME_ORG_SLUG;
  await startMemoryMongo();
  ({ PUT: putOrg } = await import('../app/api/internal/console/orgs/[id]/route'));
  ({ GET: getLogo } = await import('../app/api/org-logo/[slug]/route'));
  orgs = await import('@/lib/orgs');
});
afterAll(async () => {
  delete process.env.CONSOLE_SECRET;
  await stopMemoryMongo();
});

describe('checks', () => {
  it('knows PNG and WEBP by their first bytes, not SVG', () => {
    expect(sniffLogo(PNG())).toBe('image/png');
    expect(sniffLogo(WEBP)).toBe('image/webp');
    expect(sniffLogo(SVG)).toBeNull();
  });
  it('parseConsoleLogo: undefined keeps, null removes, a good logo passes, bad ones are refused', () => {
    expect(parseConsoleLogo(undefined)).toEqual({ ok: true, logo: undefined });
    expect(parseConsoleLogo(null)).toEqual({ ok: true, logo: null });
    const good = parseConsoleLogo(logoOf(PNG()));
    expect(good).toMatchObject({ ok: true, logo: { mime: 'image/png', sha256: sha(PNG()), size: PNG().length } });
    expect(parseConsoleLogo({ ...logoOf(SVG), mime: 'image/svg+xml' })).toMatchObject({ ok: false });
    expect(parseConsoleLogo(logoOf(SVG))).toMatchObject({ ok: false, message: expect.stringContaining('not a image/png') });
    expect(parseConsoleLogo(logoOf(PNG(), 'image/webp'))).toMatchObject({ ok: false });
    expect(parseConsoleLogo({ ...logoOf(PNG()), sha256: 'a'.repeat(64) })).toMatchObject({ ok: false, message: expect.stringContaining('does not match') });
    expect(parseConsoleLogo(logoOf(PNG(MAX_LOGO_BYTES)))).toMatchObject({ ok: false, message: expect.stringContaining('200 KB') });
    expect(parseConsoleLogo({ ...logoOf(PNG()), data: 'not base64!' })).toMatchObject({ ok: false });
    expect(parseConsoleLogo('x')).toMatchObject({ ok: false });
    expect(parseConsoleLogo(logoOf(PNG(MAX_LOGO_BYTES - 32)))).toMatchObject({ ok: true }); // exactly 200 KB
  });
  it('orgLogoUrl: versioned by the sha256, null without a logo', () => {
    expect(orgLogoUrl('acme', 'ab'.repeat(32))).toBe(`/api/org-logo/acme?v=${'ab'.repeat(8)}`);
    expect(orgLogoUrl('acme', undefined)).toBeNull();
  });
});

describe('Console PUT + public logo route', () => {
  it('stores the logo; the org info gets its URL; the route serves the exact bytes with safe headers', async () => {
    const r = await put(org({ logo: logoOf(PNG()) }));
    expect(r.status).toBe(200);
    const info = (await orgs.findOrgBySlug(SLUG))!;
    expect(info.logoUrl).toBe(`/api/org-logo/${SLUG}?v=${sha(PNG()).slice(0, 16)}`);
    expect(JSON.stringify(info)).not.toContain(PNG().toString('base64')); // the page never loads the bytes
    const { res, bytes } = await fetchLogo(SLUG, sha(PNG()).slice(0, 16));
    expect(res.status).toBe(200);
    expect(bytes.equals(PNG())).toBe(true);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect((await fetchLogo(SLUG)).res.headers.get('cache-control')).toBe('public, max-age=300');
  });

  it('a PUT without a logo key (older Console) keeps it; a new logo replaces it; logo null removes it', async () => {
    expect((await put(org({ name: 'Logo Lender Renamed' }))).status).toBe(200);
    expect((await fetchLogo()).bytes.equals(PNG())).toBe(true);
    expect((await put(org({ logo: logoOf(WEBP, 'image/webp') }))).status).toBe(200);
    const w = await fetchLogo();
    expect([w.res.headers.get('content-type'), w.bytes.equals(WEBP)]).toEqual(['image/webp', true]);
    expect((await put(org({ logo: null }))).status).toBe(200);
    expect((await fetchLogo()).res.status).toBe(404);
    expect((await orgs.findOrgBySlug(SLUG))!.logoUrl).toBeNull();
  });

  it('refuses a bad logo with 422 and changes nothing', async () => {
    expect((await put(org({ logo: logoOf(PNG()) }))).status).toBe(200);
    const bad = await put(org({ name: 'Should Not Change', logo: { ...logoOf(SVG), mime: 'image/png' } }));
    expect(bad.status).toBe(422);
    expect((await orgs.findOrgBySlug(SLUG))!.name).toBe('Logo Lender');
    expect((await fetchLogo()).bytes.equals(PNG())).toBe(true);
  });

  it('a body over 512 KB is refused (413)', async () => {
    expect((await put({}, 'x'.repeat(512 * 1024 + 1))).status).toBe(413);
  });

  it('disabled org or LOS off: the logo route answers 404 (the logo stays stored for when it is open again)', async () => {
    expect((await put(org({ status: 'disabled', logo: logoOf(PNG()) }))).status).toBe(200);
    expect((await fetchLogo()).res.status).toBe(404);
    expect((await orgs.publicOrgPage(SLUG)).state).toBe('inactive');
    expect((await put(org({ apps: { los: false, crm: true, lms: false } }))).status).toBe(200);
    expect((await fetchLogo()).res.status).toBe(404);
    expect((await put(org())).status).toBe(200); // active + LOS on again
    expect((await fetchLogo()).bytes.equals(PNG())).toBe(true);
  });

  it('unknown slug, bad slug and an org without logo: 404', async () => {
    expect((await fetchLogo('no-such-org')).res.status).toBe(404);
    expect((await fetchLogo('Bad Slug!')).res.status).toBe(404);
    expect((await fetchLogo('correm')).res.status).toBe(404); // built-in home org: no logo
  });
});

describe('header', () => {
  const render = (props: Parameters<typeof SiteHeader>[0]) => renderToStaticMarkup(createElement(SiteHeader, props));
  it.each(['public', 'apply'] as const)('%s: "| <logo> <name>" with a logo, name only without', (variant) => {
    const withLogo = render({ variant, orgName: 'Logo Lender', orgLogo: '/api/org-logo/acme?v=abcd' });
    expect(withLogo).toContain('data-testid="header-org-logo"');
    expect(withLogo).toContain('src="/api/org-logo/acme?v=abcd"');
    expect(withLogo.indexOf('header-org-logo')).toBeLessThan(withLogo.indexOf('header-org-name'));
    for (const orgLogo of [undefined, null]) {
      const html = render({ variant, orgName: 'Logo Lender', orgLogo });
      expect(html).not.toContain('header-org-logo');
      expect(html).toContain('Logo Lender');
    }
  });
  it('no org name: no logo either', () => {
    expect(render({ variant: 'public', orgLogo: '/api/org-logo/acme?v=abcd' })).not.toContain('<img');
  });
  it('the "not active" page has no logo and no org name', () => {
    const html = renderToStaticMarkup(createElement(OrgLinkInactive));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('org-logo');
    expect(html).not.toContain('Logo Lender');
  });
});
