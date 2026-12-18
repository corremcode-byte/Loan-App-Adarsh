/**
 * The staff settings page's browser-side checks (lib/staffSettings.ts) must say the same as the server.
 */
import { slugAllowed, RESERVED_SLUGS } from '@/lib/suite/provision';
import { MAX_LOGO_BYTES, LOGO_MIMES, sniffLogo } from '@/lib/orgLogo';
import {
  formatBytes, linkNameProblem, linkOrigin, linkState, LOGO_MAX_BYTES, LOGO_TYPES, logoFileProblem, previewLink,
  qrFileName, RESERVED_LINK_NAMES, sniffImage, tidyLinkName,
} from '@/lib/staffSettings';

describe('link name (slug) rules', () => {
  const samples = [
    'acme', 'acme-finance', 'a1b', 'ab', 'a', '', 'Acme', 'acme_fin', 'acme fin', 'acme--fin', '-acme', 'acme-',
    'x'.repeat(40), 'x'.repeat(41), 'apply', 'staff', 'api', 'settings', '_next', 'emi-calculator', 'acme.co', 'acmé',
    '123', '1-2', 'a-b-c', 'abc/def', 'abc?x', 'loan@home',
  ];

  it.each(samples)('%j: the browser agrees with the server', (s) => {
    expect(linkNameProblem(s) === null).toBe(slugAllowed(s));
  });

  it('the reserved list is the server list', () => {
    expect([...RESERVED_LINK_NAMES].sort()).toEqual([...RESERVED_SLUGS].sort());
  });

  it('names the bad characters in plain words', () => {
    expect(linkNameProblem('acme_fin!')).toMatch(/Not allowed: "_", "!"/);
    expect(linkNameProblem('ACME')).toMatch(/small letters/);
    expect(linkNameProblem('ab')).toBe('Use at least 3 characters.');
    expect(linkNameProblem('x'.repeat(41))).toBe('Use at most 40 characters.');
    expect(linkNameProblem('acme--x')).toMatch(/single hyphens/);
    expect(linkNameProblem('-acme')).toMatch(/start or end/);
    expect(linkNameProblem('apply')).toMatch(/reserved/);
    expect(linkNameProblem('')).toBe('Enter a link name.');
  });

  it('tidies what is typed: lower case, spaces to hyphens', () => {
    expect(tidyLinkName('Acme Finance')).toBe('acme-finance');
  });
});

describe('link preview', () => {
  it('builds the new link on the same site', () => {
    expect(previewLink('https://los.example.test/acme', 'acme-fin')).toBe('https://los.example.test/acme-fin');
    expect(previewLink('https://los.example.test/', 'new-name')).toBe('https://los.example.test/new-name');
    expect(linkOrigin('not a url')).toBe('');
  });

  it('link state', () => {
    expect(linkState({ publicLink: true, losOn: true })).toBe('open');
    expect(linkState({ publicLink: false, losOn: true })).toBe('closed');
    expect(linkState({ publicLink: true, losOn: false })).toBe('los-off');
  });

  it('QR file name', () => {
    expect(qrFileName('acme')).toBe('loan-application-qr-acme.png');
  });
});

describe('logo rules', () => {
  it('same limit and types as the server', () => {
    expect(LOGO_MAX_BYTES).toBe(MAX_LOGO_BYTES);
    expect([...LOGO_TYPES]).toEqual([...LOGO_MIMES]);
  });

  it('sniffs the same way as the server', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const webp = Uint8Array.from(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'));
    const svg = Uint8Array.from(Buffer.from('<svg xmlns="x"></svg>', 'latin1'));
    for (const b of [png, jpg, webp, svg, new Uint8Array()]) expect(sniffImage(b)).toBe(sniffLogo(b));
  });

  it('explains a wrong size or type', () => {
    expect(logoFileProblem({ size: 1000, type: 'image/png' })).toBeNull();
    expect(logoFileProblem({ size: LOGO_MAX_BYTES, type: 'image/webp' })).toBeNull();
    expect(logoFileProblem({ size: LOGO_MAX_BYTES + 1, type: 'image/png' })).toMatch(/must be 200 KB or smaller/);
    expect(logoFileProblem({ size: 10, type: 'image/svg+xml' })).toMatch(/SVG files are not accepted/);
    expect(logoFileProblem({ size: 10, type: 'application/pdf' })).toMatch(/PNG, JPG or WEBP/);
    expect(logoFileProblem({ size: 0, type: 'image/png' })).toMatch(/empty/);
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 bytes');
    expect(formatBytes(180 * 1024)).toBe('180 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});
