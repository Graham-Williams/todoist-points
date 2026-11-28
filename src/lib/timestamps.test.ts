// Unit tests for the dashboard timestamp helpers. The timezone is pinned
// before any Date is created, so "local" means US Eastern here.
process.env.TZ = "America/New_York";

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatWhen, parseTimestamp } from "./timestamps.ts";

const iso = (s: string) => parseTimestamp(s)?.toISOString() ?? null;

test("SQLite datetime('now') output is UTC, not local", () => {
  assert.equal(iso("2026-11-28 03:30:00"), "2026-11-28T03:30:00.000Z");
  const d = parseTimestamp("2026-11-28 03:30:00")!;
  // 03:30 UTC is the previous evening in New York.
  assert.equal(d.getDate(), 27);
  assert.equal(d.getHours(), 22);
  assert.equal(d.getMinutes(), 30);
});

test("ISO with Z, fractional micros, offsets and no zone", () => {
  assert.equal(iso("2026-11-28T14:15:00Z"), "2026-11-28T14:15:00.000Z");
  assert.equal(iso("2026-11-28T14:15:00.123456Z"), "2026-11-28T14:15:00.123Z");
  assert.equal(iso("2026-11-20T12:00:05.000000Z"), "2026-11-20T12:00:05.000Z");
  assert.equal(iso("2026-11-28T14:15:00.5Z"), "2026-11-28T14:15:00.500Z");
  assert.equal(iso("2026-11-28T09:15:00-05:00"), "2026-11-28T14:15:00.000Z");
  assert.equal(iso("2026-11-28T19:45:00+0530"), "2026-11-28T14:15:00.000Z");
  assert.equal(iso("2026-11-28T14:15Z"), "2026-11-28T14:15:00.000Z");
  assert.equal(iso("2026-11-28T14:15:00"), "2026-11-28T14:15:00.000Z");
});

test("junk and empty values are null", () => {
  for (const bad of [
    null, undefined, "", "   ", "yesterday", "2026-11-28", "2026-13-01 00:00:00",
    "2026-02-30 10:00:00", "2026-11-28 24:00:00", "2026-11-28T14:15:00+25:00",
    "2026-11-28 14:15:00Z extra", "1732800000",
  ]) {
    assert.equal(parseTimestamp(bad), null, String(bad));
  }
});

// "now" is Sat Nov 28 2026, 3:00 PM in New York.
const now = new Date(2026, 10, 28, 15, 0);

test("formatWhen: today, yesterday, same year, other year", () => {
  assert.equal(formatWhen(new Date(2026, 10, 28, 14, 15), now), "Today, 2:15 PM");
  assert.equal(formatWhen(new Date(2026, 10, 27, 9, 3), now), "Yesterday, 9:03 AM");
  assert.equal(formatWhen(new Date(2026, 10, 24, 14, 15), now), "Nov 24, 2:15 PM");
  assert.equal(formatWhen(new Date(2025, 11, 30, 14, 15), now), "Dec 30, 2025, 2:15 PM");
});

test("formatWhen: a stored SQLite time lands on the local day", () => {
  // 03:30 UTC on the 28th is 10:30 PM on the 27th in New York.
  assert.equal(formatWhen(parseTimestamp("2026-11-28 03:30:00")!, now), "Yesterday, 10:30 PM");
});

test("formatWhen: the midnight boundary", () => {
  const justAfter = new Date(2026, 10, 28, 0, 0, 30);
  assert.equal(formatWhen(new Date(2026, 10, 28, 0, 0), justAfter), "Today, 12:00 AM");
  assert.equal(formatWhen(new Date(2026, 10, 27, 23, 59), justAfter), "Yesterday, 11:59 PM");
  assert.equal(formatWhen(new Date(2026, 10, 26, 23, 59), justAfter), "Nov 26, 11:59 PM");
  // New Year: Dec 31 is yesterday, Dec 30 shows its year.
  const newYear = new Date(2027, 0, 1, 0, 5);
  assert.equal(formatWhen(new Date(2026, 11, 31, 23, 50), newYear), "Yesterday, 11:50 PM");
  assert.equal(formatWhen(new Date(2026, 11, 30, 23, 50), newYear), "Dec 30, 2026, 11:50 PM");
});

test("formatWhen: yesterday across a DST change", () => {
  // "Yesterday" is a calendar date, not now minus 24 hours. US clocks fall
  // back on Sun Nov 1 2026 (a 25-hour day): late that evening, 24 hours ago is
  // still Nov 1, but Oct 31 is yesterday.
  const nov1Late = new Date(2026, 10, 1, 23, 30);
  assert.equal(formatWhen(new Date(2026, 9, 31, 20, 0), nov1Late), "Yesterday, 8:00 PM");
  assert.equal(formatWhen(new Date(2026, 9, 30, 23, 45), nov1Late), "Oct 30, 11:45 PM");
  // Clocks spring forward on Sun Mar 8 2026 (a 23-hour day): just after
  // midnight on the 9th, 24 hours ago is already Mar 7, but Mar 8 is yesterday.
  const mar9Early = new Date(2026, 2, 9, 0, 30);
  assert.equal(formatWhen(new Date(2026, 2, 8, 12, 0), mar9Early), "Yesterday, 12:00 PM");
  assert.equal(formatWhen(new Date(2026, 2, 7, 23, 45), mar9Early), "Mar 7, 11:45 PM");
});
