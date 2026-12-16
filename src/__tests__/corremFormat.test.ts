/**
 * Shared Correm formatters (lib/correm-format.ts): the same cases as
 * deploy-today/ui-round3/shared/correm-format.test.mjs, so LOS gives the same outputs as LMS, CRM and Console.
 */
import {
  formatINR, formatINRCompact, formatDate, formatDateTime, formatRelative, toInputDate, parseInputDate,
} from '@/lib/correm-format';

describe('money', () => {
  it('formats rupees the shared way', () => {
    expect(formatINR(100000)).toBe('₹1,00,000');
    expect(formatINR(1234.5)).toBe('₹1,234.50');
    expect(formatINR(1234, { decimals: 2 })).toBe('₹1,234.00');
    expect(formatINR('1,00,000')).toBe('₹1,00,000');
    expect(formatINR(-500)).toBe('-₹500');
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(null)).toBe('—');
    expect(formatINR('abc')).toBe('—');
    expect(formatINRCompact(250000)).toBe('₹2.5 L');
    expect(formatINRCompact(600000000)).toBe('₹60.0 Cr');
    expect(formatINRCompact(99999)).toBe('₹99,999');
    for (const v of [formatINR(5), formatINR(5.25), formatINRCompact(1e8)]) {
      expect(v.includes('$') || v.includes('Rs') || v.includes('₹ ')).toBe(false);
    }
  });
});

describe('dates in IST', () => {
  it('formats dates and date+time in IST', () => {
    expect(formatDate('2026-01-05')).toBe('5 Jan 2026');
    expect(formatDate('2026-01-04T20:00:00Z')).toBe('5 Jan 2026'); // 01:30 IST next day
    expect(formatDateTime('2026-01-05T05:12:00Z')).toBe('5 Jan 2026, 10:42 AM');
    expect(formatDateTime('2026-01-05T12:12:00Z')).toBe('5 Jan 2026, 5:42 PM');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('nope')).toBe('—');
  });
});

describe('relative', () => {
  it('just now / m / h / d ago, then the date', () => {
    const now = new Date('2026-01-10T00:00:00Z');
    expect(formatRelative(new Date(now.getTime() - 20e3), now)).toBe('just now');
    expect(formatRelative(new Date(now.getTime() - 5 * 60e3), now)).toBe('5m ago');
    expect(formatRelative(new Date(now.getTime() - 3 * 3600e3), now)).toBe('3h ago');
    expect(formatRelative(new Date(now.getTime() - 2 * 86400e3), now)).toBe('2d ago');
    expect(formatRelative('2026-01-01T00:00:00Z', now)).toBe('1 Jan 2026');
  });
});

describe('dd/mm/yyyy input', () => {
  it('converts both ways and rejects invalid days', () => {
    expect(toInputDate('2026-01-05')).toBe('05/01/2026');
    expect(parseInputDate('05/01/2026')).toBe('2026-01-05');
    expect(parseInputDate('31/02/2026')).toBeNull();
    expect(parseInputDate('2026-01-05')).toBeNull();
  });
});

describe('UI standard v1.2 date rules (formatters v1.5)', () => {
  it('uses a fixed 3-letter month (never "Sept") and no zero padding', () => {
    expect(formatDate('2026-09-01')).toBe('1 Sep 2026');
    expect(formatDate('2026-12-16')).toBe('16 Dec 2026');
    expect(formatDateTime('2026-09-01T03:35:00Z')).toBe('1 Sep 2026, 9:05 AM');
    expect(formatDateTime('2026-09-01T18:30:00Z')).toBe('2 Sep 2026, 12:00 AM');
    expect(formatDateTime('2026-09-01T06:30:00Z')).toBe('1 Sep 2026, 12:00 PM');
  });

  it('says "just now" below 45 seconds, then minutes', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    expect(formatRelative(new Date(now.getTime() - 44_000), now)).toBe('just now');
    expect(formatRelative(new Date(now.getTime() - 45_000), now)).toBe('1m ago');
  });
});
