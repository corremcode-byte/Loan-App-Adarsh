/**
 * The one money formatter of LOS: Indian Rupees with Indian digit grouping, like the LMS
 * (₹ + toLocaleString('en-IN'), no decimals): 100000 -> "₹1,00,000", 0 -> "₹0", 1234.56 -> "₹1,235".
 * Use it for every amount a person sees (pages, messages, emails).
 */
export function formatINR(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  const digits = Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  return `${n < 0 && digits !== '0' ? '-' : ''}₹${digits}`;
}
