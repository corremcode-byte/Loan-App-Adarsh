import { formatINR as sharedFormatINR } from '@/lib/correm-format';

/**
 * The LOS money formatter: a thin wrapper over the shared Correm formatter (lib/correm-format.ts, UI round 3),
 * kept so existing callers keep working. ₹ + Indian grouping, paise only when there are paise:
 * 100000 -> "₹1,00,000", 0 -> "₹0", 1234.5 -> "₹1,234.50", not a number -> "—".
 * Use it for every amount a person sees (pages, messages, emails).
 */
export function formatINR(amount: number, opts: { decimals?: number } = {}): string {
  return sharedFormatINR(amount, opts);
}
