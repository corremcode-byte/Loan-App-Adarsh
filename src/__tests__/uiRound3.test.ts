/**
 * UI round 3 (deploy-today/ui-round3/SPEC.md) pins for the LOS look: Light / Dark switch in both headers,
 * the pre-paint theme script, no alert()/confirm() (errors are toasts), no typed hex colours in components,
 * no hand-written SVG icons (lucide-react only; the two score / donut charts are drawings, not icons).
 */
import fs from 'fs';
import path from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SiteHeader from '@/components/layout/SiteHeader';
import { THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from '@/lib/theme';

jest.mock('next/navigation', () => ({ usePathname: () => '/' }));

const SRC = path.join(__dirname, '..');
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(entry.name)) out.push(full);
  }
  return out;
}
const uiFiles = [...walk(path.join(SRC, 'components')), ...walk(path.join(SRC, 'app'))];
const read = (f: string) => fs.readFileSync(f, 'utf8');

describe('dark mode', () => {
  it.each(['public', 'apply'] as const)('%s header has the Light / Dark button (light by default)', (variant) => {
    const html = renderToStaticMarkup(createElement(SiteHeader, { variant }));
    expect(html).toContain('data-testid="theme-toggle"');
    expect(html).toContain('aria-label="Switch to dark mode"');
  });

  it('the pre-paint script reads los-theme and only ever adds the dark class (default light, no device follow)', () => {
    expect(THEME_STORAGE_KEY).toBe('los-theme');
    expect(THEME_INIT_SCRIPT).toContain("localStorage.getItem('los-theme')==='dark'");
    expect(THEME_INIT_SCRIPT).not.toContain('prefers-color-scheme');
  });
});

describe('components follow the Correm tokens', () => {
  it('no alert() / confirm() in the UI', () => {
    for (const f of uiFiles) expect([f, /\b(window\.)?(alert|confirm)\(/.test(read(f))]).toEqual([f, false]);
  });

  it('no typed hex colours in components and pages', () => {
    for (const f of uiFiles) expect([f, read(f).match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?!;)/g)]).toEqual([f, null]);
  });

  it('no hand-written SVG icons (only the two chart drawings)', () => {
    const withSvg = uiFiles.filter((f) => read(f).includes('<svg')).map((f) => path.basename(f)).sort();
    expect(withSvg).toEqual(['EMICalculator.tsx', 'EligibilityResult.tsx']);
  });
});
