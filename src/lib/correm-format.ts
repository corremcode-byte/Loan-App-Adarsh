/*
 * Correm shared formatters v1.5 (UI standard v1.2 §28; v1.4 = UI round 3) — the SAME behaviour in LOS, LMS, CRM and Console.
 * TypeScript port of deploy-today/ui-round3/shared/correm-format.js: only the types differ, the outputs are identical.
 *
 *   formatINR(100000)              -> "₹1,00,000"
 *   formatINR(1234.5)              -> "₹1,234.50"      (paise shown only when there are paise)
 *   formatINR(1234, {decimals: 2}) -> "₹1,234.00"      (statements, SOA, schedules, PDFs)
 *   formatINR(-500)                -> "-₹500"
 *   formatINR(null)                -> "—"
 *   formatINRCompact(250000)       -> "₹2.5 L"   formatINRCompact(600000000) -> "₹60.0 Cr"
 *   formatDate("2026-01-05")       -> "5 Jan 2026"    (IST; day not padded, 3-letter month: "Sep", never "Sept")
 *   formatDateTime(date)           -> "5 Jan 2026, 9:05 AM" (IST; hour not padded)
 *   formatRelative(date, now)      -> "just now" (< 45 s) | "5m ago" | "3h ago" | "2d ago" | "5 Jan 2026" (7 days and older)
 *   toInputDate("2026-01-05")      -> "05/01/2026"    parseInputDate("05/01/2026") -> "2026-01-05" (null if invalid)
 *
 * Never "Rs.", never "$", no space after ₹. Time zone is always Asia/Kolkata (IST), whatever the browser's is.
 */
const TZ = 'Asia/Kolkata';
const EMPTY = '—';
// Fixed month names: Intl's short month differs by ICU version ("Sep" vs "Sept"), so it is never used.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Amount = number | string | null | undefined;
type DateLike = Date | string | number | null | undefined;

function toNumber(value: Amount): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function formatINR(value: Amount, { decimals }: { decimals?: number } = {}): string {
  const n = toNumber(value);
  if (n === null) return EMPTY;
  const abs = Math.abs(n);
  const hasPaise = Math.round(abs * 100) % 100 !== 0;
  const d = decimals ?? (hasPaise ? 2 : 0);
  const body = abs.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${n < 0 ? '-' : ''}₹${body}`;
}

export function formatINRCompact(value: Amount): string {
  const n = toNumber(value);
  if (n === null) return EMPTY;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(1)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(1)} L`;
  return formatINR(n);
}

function toDate(value: DateLike): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  // A bare yyyy-mm-dd is a calendar day: read it as midnight IST, not UTC.
  const s = String(value);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:30`) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parts(d: Date, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...opts }).formatToParts(d)) out[p.type] = p.value;
  return out;
}

export function formatDate(value: DateLike): string {
  const d = toDate(value);
  if (!d) return EMPTY;
  const p = parts(d, { day: 'numeric', month: 'numeric', year: 'numeric' });
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
}

export function formatDateTime(value: DateLike): string {
  const d = toDate(value);
  if (!d) return EMPTY;
  const p = parts(d, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${Number(p.hour)}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}

export function formatRelative(value: DateLike, now: Date = new Date()): string {
  const d = toDate(value);
  if (!d) return EMPTY;
  const sec = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 1000));
  if (sec < 45) return 'just now';
  if (sec < 3600) return `${Math.max(1, Math.floor(sec / 60))}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)}d ago`;
  return formatDate(d);
}

export function toInputDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export function parseInputDate(text: string | null | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || '').trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const d = new Date(Date.UTC(+yyyy, +mm - 1, +dd));
  if (d.getUTCFullYear() !== +yyyy || d.getUTCMonth() !== +mm - 1 || d.getUTCDate() !== +dd) return null;
  return `${yyyy}-${mm}-${dd}`;
}
