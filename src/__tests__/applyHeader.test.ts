/**
 * LOS header (multi-org): "LOS | <org name>" on the home org's pages and
 * on /<slug>; every link stays in that org's LOS (basePath).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SiteHeader from '@/components/layout/SiteHeader';
import SiteFooter from '@/components/layout/SiteFooter';

let mockPath = '/test-lender';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));

const render = (props: Parameters<typeof SiteHeader>[0]) => renderToStaticMarkup(createElement(SiteHeader, props));
const hrefs = (html: string) => Array.from(html.matchAll(/href="([^"]*)"/g), (m) => m[1]);

describe('header shows the lender org', () => {
  it.each(['public', 'apply'] as const)('%s header: "LOS" and the org name', (variant) => {
    const html = render({ variant, orgName: 'Correm Advisory India Pvt. Ltd.' });
    expect(html).toContain('>LOS</span>');
    expect(html).toContain('aria-label="LOS home"');
    expect(html).not.toMatch(/Loan ?Ease/i);
    expect(html).toContain('data-testid="header-org-name"');
    expect(html).toContain('Correm Advisory India Pvt. Ltd.');
  });

  it('a long name is cut with an ellipsis and the full name is in the tooltip', () => {
    const name = 'A Very Long Lender Company Name Private Limited For Testing';
    const html = render({ variant: 'public', orgName: name });
    expect(html).toMatch(/class="[^"]*\btruncate\b[^"]*" title="A Very Long Lender Company Name Private Limited For Testing"/);
    expect(html).toContain('min-w-0');
  });

  it.each(['public', 'apply'] as const)('%s header without an org name: no name block (as before)', (variant) => {
    for (const orgName of [undefined, '', '   ']) {
      const html = render({ variant, orgName });
      expect(html).toContain('>LOS</span>');
      expect(html).not.toContain('header-org-name');
    }
  });
});

describe('LOS version under the wordmark (like the LMS)', () => {
  it.each(['public', 'apply'] as const)('%s header shows v<version> with data-testid="app-version"', (variant) => {
    const html = render({ variant, orgName: 'Correm' });
    expect(html).toMatch(
      /<span class="mt-0\.5 text-\[10px\] leading-none font-normal text-faint tracking-wide" data-testid="app-version" title="Version [^"]+">v[^<]+<\/span>/,
    );
    // The wordmark itself is the one-word "LOS" in the --cu-wordmark colour.
    expect(html).toMatch(/class="[^"]*\btext-wordmark\b[^"]*">LOS<\/span>/);
  });

  it('the footer has the name but no version', () => {
    const html = renderToStaticMarkup(createElement(SiteFooter));
    expect(html).toContain('LOS. All rights reserved.');
    expect(html).not.toContain('app-version');
    expect(html).not.toMatch(/Loan ?Ease/i);
  });

  it('the version comes from package.json at build time (next.config.ts env), never hardcoded', async () => {
    const { default: nextConfig } = await import('../../next.config');
    const pkg = await import('../../package.json');
    expect(nextConfig.env?.NEXT_PUBLIC_APP_VERSION).toBe(pkg.version);
  });

  it('APP_VERSION reads NEXT_PUBLIC_APP_VERSION, "dev" when unset', async () => {
    const prev = process.env.NEXT_PUBLIC_APP_VERSION;
    try {
      await jest.isolateModulesAsync(async () => {
        process.env.NEXT_PUBLIC_APP_VERSION = '9.8.7';
        expect((await import('@/lib/version')).APP_VERSION).toBe('9.8.7');
      });
      await jest.isolateModulesAsync(async () => {
        delete process.env.NEXT_PUBLIC_APP_VERSION;
        expect((await import('@/lib/version')).APP_VERSION).toBe('dev');
      });
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_VERSION;
      else process.env.NEXT_PUBLIC_APP_VERSION = prev;
    }
  });
});

describe('links stay in the org', () => {
  it('home org (no basePath): /, /apply, /emi-calculator', () => {
    mockPath = '/';
    const links = hrefs(render({ variant: 'public', orgName: 'Correm' }));
    expect(links).toEqual(expect.arrayContaining(['/', '/apply', '/emi-calculator']));
    expect(links.every((h) => !h.startsWith('/correm'))).toBe(true);
  });

  it('another org: /<slug>, /<slug>/apply, /<slug>/emi-calculator — never the home org\'s pages', () => {
    mockPath = '/test-lender';
    const links = hrefs(render({ variant: 'public', orgName: 'Test Lender Co', basePath: '/test-lender' }));
    expect(links).toEqual(expect.arrayContaining(['/test-lender', '/test-lender/apply', '/test-lender/emi-calculator']));
    expect(links).not.toContain('/');
    expect(links).not.toContain('/apply');
    expect(links).not.toContain('/emi-calculator');
  });

  it('apply header of another org: logo -> /<slug>, EMI -> /<slug>/emi-calculator', () => {
    const links = hrefs(render({ variant: 'apply', orgName: 'Test Lender Co', basePath: '/test-lender' }));
    expect(links).toEqual(['/test-lender', '/test-lender/emi-calculator']);
  });

  it('the footer shows the contact email', () => {
    const html = renderToStaticMarkup(createElement(SiteFooter));
    expect(html).toContain('Contact');
    expect(html).toContain('href="mailto:contact@corremadvisory.com"');
    expect(html).toContain('>contact@corremadvisory.com</a>');
  });

  it('footer quick links follow the org too', () => {
    const links = hrefs(renderToStaticMarkup(createElement(SiteFooter, { basePath: '/test-lender' })));
    expect(links).toEqual(['/test-lender', '/test-lender/apply', '/test-lender/emi-calculator', 'mailto:contact@corremadvisory.com']);
    expect(hrefs(renderToStaticMarkup(createElement(SiteFooter)))).toEqual(['/', '/apply', '/emi-calculator', 'mailto:contact@corremadvisory.com']);
  });
});

describe('the "not active" page', () => {
  it('is generic: no org name, no form', async () => {
    const { default: OrgLinkInactive } = await import('@/components/apply/OrgLinkInactive');
    const html = renderToStaticMarkup(createElement(OrgLinkInactive));
    expect(html).toContain('This link is not active right now');
    expect(html).not.toMatch(/<form|<input/);
    expect(html).not.toContain('Applications are closed');
  });
});
