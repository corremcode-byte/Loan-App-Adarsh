/**
 * Home org links (lib/homeOrg.ts + src/proxy.ts): the home org has no slug in
 * its links, other orgs are los.../<slug>, and /<home slug>/... moves (301)
 * to the same page without the slug.
 */
import { homeOrgSlug, orgBasePath, orgPath, homeSlugRedirect } from '@/lib/homeOrg';
import { proxy } from '@/proxy';
import { NextRequest } from 'next/server';

describe('homeOrgSlug', () => {
  it('HOME_ORG_SLUG first, then DEFAULT_ORG_SLUG, then "correm"', () => {
    expect(homeOrgSlug({ HOME_ORG_SLUG: 'Acme', DEFAULT_ORG_SLUG: 'other' })).toBe('acme');
    expect(homeOrgSlug({ DEFAULT_ORG_SLUG: 'other' })).toBe('other');
    expect(homeOrgSlug({})).toBe('correm');
    expect(homeOrgSlug({ HOME_ORG_SLUG: '' })).toBe('correm');
  });
});

describe('org paths', () => {
  it('the home org has no slug; any other org has /<slug>', () => {
    expect(orgBasePath(undefined, 'correm')).toBe('');
    expect(orgBasePath('correm', 'correm')).toBe('');
    expect(orgBasePath('Test-Lender', 'correm')).toBe('/test-lender');
  });

  it('pages under the base path', () => {
    expect(orgPath('', '/')).toBe('/');
    expect(orgPath('', '/apply')).toBe('/apply');
    expect(orgPath('/test-lender', '/')).toBe('/test-lender');
    expect(orgPath('/test-lender', '/apply')).toBe('/test-lender/apply');
    expect(orgPath('/test-lender', '/emi-calculator')).toBe('/test-lender/emi-calculator');
  });
});

describe('/<home slug>/... -> same page without the slug', () => {
  it.each([
    ['/correm', '/'],
    ['/correm/', '/'],
    ['/Correm', '/'],
    ['/correm/apply', '/apply'],
    ['/correm/emi-calculator', '/emi-calculator'],
  ])('%s -> %s', (from, to) => {
    expect(homeSlugRedirect(from, 'correm')).toBe(to);
  });

  it.each(['/', '/apply', '/test-lender', '/test-lender/apply', '/corremx', '/emi-calculator'])('%s is left alone', (p) => {
    expect(homeSlugRedirect(p, 'correm')).toBeNull();
  });

  it('the proxy answers 301 with the query string kept', () => {
    delete process.env.HOME_ORG_SLUG;
    delete process.env.DEFAULT_ORG_SLUG;
    const res = proxy(new NextRequest('https://los.corremadvisory.com/correm/apply?x=1'));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://los.corremadvisory.com/apply?x=1');
  });

  it('the proxy leaves other orgs and the home pages alone', () => {
    for (const p of ['/', '/apply', '/test-lender', '/test-lender/apply']) {
      const res = proxy(new NextRequest(`https://los.corremadvisory.com${p}`));
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-middleware-next')).toBe('1');
    }
  });
});
