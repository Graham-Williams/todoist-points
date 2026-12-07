// Balance-over-time helpers for the dashboard chart. Pure and DB-free
// (unit-tested in balanceHistory.test.ts, which pins a timezone).
//
// The server (getBalanceHistory in queries.ts) turns every ledger row and
// balance adjustment, in time order, into a compact list of points: the
// running balance at the end of each 15-minute UTC slot that had any activity.
// Every UTC offset in use is a multiple of 15 minutes, so a slot never
// straddles a local midnight and the browser can bucket the points into the
// VIEWER's local days exactly (the server runs in UTC and can't).

export const SLOT_MS = 15 * 60 * 1000;

// [slot index (ms / SLOT_MS, floored), balance after that slot's events]
export type BalancePoint = [slot: number, balance: number];

// Collapse time-ordered events into BalancePoints. An event whose time is
// unknown (null) still counts toward the balance: it is folded into the next
// point. The last point's balance is the sum of every delta.
export function toBalancePoints(
  events: { ms: number | null; delta: number }[]
): BalancePoint[] {
  const out: BalancePoint[] = [];
  let balance = 0;
  for (const { ms, delta } of events) {
    balance += delta;
    if (ms === null || !Number.isFinite(ms)) continue;
    const slot = Math.floor(ms / SLOT_MS);
    const last = out[out.length - 1];
    if (last && last[0] === slot) last[1] = balance;
    else out.push([slot, balance]);
  }
  return out;
}

export interface DayBalance {
  date: string; // local YYYY-MM-DD
  ms: number; // local midnight that starts the day
  balance: number; // balance at the end of the day
}

export const RANGES = [
  { key: "30D", days: 30, label: "last 30 days" },
  { key: "90D", days: 90, label: "last 90 days" },
  { key: "1Y", days: 365, label: "last year" },
  { key: "All", days: null, label: "all time" },
] as const;
export type RangeKey = (typeof RANGES)[number]["key"];

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function localMidnight(ms: number): Date {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// One end-of-day balance per LOCAL calendar day (runtime timezone), from the
// later of the first day with activity and the range start (`days` days
// ending with `now`'s day; null = all history) through today. Days with no
// events carry the balance forward. Empty when there are no points.
export function endOfDayBalances(
  points: BalancePoint[],
  now: Date,
  days: number | null
): DayBalance[] {
  if (points.length === 0) return [];
  const first = localMidnight(points[0][0] * SLOT_MS);
  const lastMs = points[points.length - 1][0] * SLOT_MS;
  // Normally today; later if the clock is behind the newest event.
  const end = localMidnight(Math.max(now.getTime(), lastMs));
  let start = first;
  if (days !== null) {
    const rangeStart = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
    if (rangeStart > start) start = rangeStart;
  }
  const out: DayBalance[] = [];
  let i = 0;
  let balance = 0;
  // Built from (y, m, d + n) so DST can't skip or repeat a day.
  for (let n = 0; ; n++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
    if (day > end) break;
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    while (i < points.length && points[i][0] * SLOT_MS < next) {
      balance = points[i][1];
      i++;
    }
    out.push({ date: ymd(day), ms: day.getTime(), balance });
  }
  return out;
}

// Round, evenly spaced whole-number axis ticks (steps of 1, 2 or 5 x 10^k) covering
// [min, max], about `target` of them. The first and last tick bound the data.
export function niceTicks(min: number, max: number, target = 4): number[] {
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.1);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  // The 1/2/5 step whose interval count lands closest to the target (fewer
  // on a tie).
  const span = (step: number) => Math.ceil(max / step) - Math.floor(min / step);
  let step = mag;
  for (const m of [1, 2, 5, 10]) {
    const s = m * mag;
    if (Math.abs(span(s) - target) <= Math.abs(span(step) - target)) step = s;
  }
  // Balances are whole numbers, so never a fractional tick.
  step = Math.max(1, step);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) {
    // Snap away floating-point dust (0.30000000000000004).
    ticks.push(Math.round(v / step) * step);
  }
  return ticks;
}

// An axis tick: in full under 10,000, compact (12K) from there; negatives
// carry a real minus sign (U+2212) like every other balance display.
export function formatTick(n: number): string {
  const abs = Math.abs(n);
  const body =
    abs >= 10000
      ? `${Number((abs / 1000).toFixed(abs >= 100000 ? 0 : 1))}K`
      : abs.toLocaleString("en-US");
  return n < 0 ? `−${body}` : body;
}
