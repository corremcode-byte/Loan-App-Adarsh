/**
 * Apply header (multi-org): the lender org whose apply link is open is shown
 * next to "LoanEase"; without an org the header is exactly as before.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SiteHeader from '@/components/layout/SiteHeader';

jest.mock('next/navigation', () => ({ usePathname: () => '/correm/apply' }));

const render = (props: Parameters<typeof SiteHeader>[0]) => renderToStaticMarkup(createElement(SiteHeader, props));

describe('apply header shows the lender org', () => {
  it('shows "LoanEase" and the org name', () => {
    const html = render({ variant: 'apply', orgName: 'Correm Advisory India Pvt. Ltd.' });
    expect(html).toContain('LoanEase');
    expect(html).toContain('data-testid="apply-org-name"');
    expect(html).toContain('Correm Advisory India Pvt. Ltd.');
    expect(html).toContain('Applying to');
    expect(html).toContain('EMI Calculator');
  });

  it('a long name is cut with an ellipsis and the full name is in the tooltip', () => {
    const name = 'A Very Long Lender Company Name Private Limited For Testing';
    const html = render({ variant: 'apply', orgName: name });
    expect(html).toMatch(/class="[^"]*\btruncate\b[^"]*" title="A Very Long Lender Company Name Private Limited For Testing"/);
    expect(html).toContain('min-w-0');
  });

  it('without an org name the header is as before (no org block)', () => {
    for (const orgName of [undefined, '', '   ']) {
      const html = render({ variant: 'apply', orgName });
      expect(html).toContain('LoanEase');
      expect(html).not.toContain('apply-org');
      expect(html).not.toContain('Applying to');
    }
  });

  it('the public header (home page) never shows an org', () => {
    const html = render({ variant: 'public', orgName: 'Correm Advisory India Pvt. Ltd.' });
    expect(html).not.toContain('apply-org');
    expect(html).not.toContain('Correm Advisory India Pvt. Ltd.');
  });
});
