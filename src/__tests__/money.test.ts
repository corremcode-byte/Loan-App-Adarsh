/**
 * The LOS money formatter (lib/money.ts): a wrapper over the shared Correm formatter (UI round 3):
 * rupees with Indian grouping, paise only when there are paise.
 */
import { formatINR } from '@/lib/money';
import { formatSlabAmount } from '@/lib/loanSlabRecommendation';

describe('formatINR', () => {
  it('₹ + Indian grouping', () => {
    expect(formatINR(100000)).toBe('₹1,00,000');
    expect(formatINR(10000000)).toBe('₹1,00,00,000');
    expect(formatINR(999)).toBe('₹999');
    expect(formatINR(35000)).toBe('₹35,000');
  });

  it('zero', () => {
    expect(formatINR(0)).toBe('₹0');
  });

  it('paise only when there are paise (shared rule)', () => {
    expect(formatINR(1234.4)).toBe('₹1,234.40');
    expect(formatINR(1234.56)).toBe('₹1,234.56');
    expect(formatINR(1234)).toBe('₹1,234');
    expect(formatINR(1234, { decimals: 2 })).toBe('₹1,234.00');
  });

  it('negative amounts and non-numbers', () => {
    expect(formatINR(-2500)).toBe('-₹2,500');
    expect(formatINR(-0.2)).toBe('-₹0.20');
    expect(formatINR(NaN)).toBe('—');
    expect(formatINR(Infinity)).toBe('—');
  });

  it('never a dollar sign', () => {
    for (const n of [0, 1, 50000, 1e9]) expect(formatINR(n)).not.toContain('$');
  });

  it('the slab formatter uses it below 1 lakh', () => {
    expect(formatSlabAmount(75000)).toBe('₹75,000');
    expect(formatSlabAmount(250000)).toBe('₹2.5 L');
  });
});
