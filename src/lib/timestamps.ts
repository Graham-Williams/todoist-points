// Parsing and formatting of "when it happened" timestamps for the dashboard.
// Pure and DB-free (unit-tested under node --test). Formatting uses the
// RUNTIME's local timezone, so it must run in the browser (see LocalTime.tsx):
// the server runs in UTC.

// SQLite datetime('now') output: UTC with no zone marker.
const SQLITE_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
// ISO 8601 with an optional fraction of any length (Todoist sends
// microseconds) and an optional zone; no zone is read as UTC, like SQLite's.
const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$/i;

// A stored timestamp as a Date, or null when it is empty or not a timestamp.
// Every stored time is UTC: SQLite's `YYYY-MM-DD HH:MM:SS` must NOT be read as
// local time (new Date() would do that).
export function parseTimestamp(s: string | null | undefined): Date | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  const m = SQLITE_RE.exec(t) ?? ISO_RE.exec(t);
  if (!m) return null;
  const [y, mo, d, h, mi] = [1, 2, 3, 4, 5].map((i) => Number(m[i]));
  const sec = Number(m[6] ?? 0);
  const ms = m[7] ? Number(m[7].slice(0, 3).padEnd(3, "0")) : 0;
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return null;
  const utc = Date.UTC(y, mo - 1, d, h, mi, sec, ms);
  // Reject days the month doesn't have (Date.UTC would roll them over).
  if (new Date(utc).getUTCDate() !== d) return null;
  const zone = m[8];
  let offsetMin = 0;
  if (zone && zone.toUpperCase() !== "Z") {
    const digits = zone.slice(1).replace(":", "");
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2));
    if (oh > 23 || om > 59) return null;
    offsetMin = (zone[0] === "-" ? -1 : 1) * (oh * 60 + om);
  }
  return new Date(utc - offsetMin * 60000);
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// `d` relative to `now`, in local time: "Today, 2:15 PM", "Yesterday, 9:03 AM",
// "Nov 24, 2:15 PM", or "Dec 30, 2025, 2:15 PM" for another year.
export function formatWhen(d: Date, now: Date): string {
  // ICU puts a narrow no-break space before AM/PM; use a plain one so the
  // output is the same on every runtime.
  const time = d
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    .replace(/ /g, " ");
  if (sameLocalDay(d, now)) return `Today, ${time}`;
  // Built from (y, m, d - 1) so DST can't skip or repeat a day.
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameLocalDay(d, yesterday)) return `Yesterday, ${time}`;
  const date = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${date}, ${time}`;
}
