// Unit tests for the balance-chart helpers. The timezone is pinned before any
// Date is created, so "local" means US Eastern here (DST included).
process.env.TZ = "America/New_York";

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SLOT_MS,
  endOfDayBalances,
  formatTick,
  niceTicks,
  toBalancePoints,
  type BalancePoint,
} from "./balanceHistory.ts";

const ms = (iso: string) => Date.parse(iso);
const slot = (iso: string) => Math.floor(ms(iso) / SLOT_MS);

test("toBalancePoints: running balance, one point per 15-minute slot", () => {
  assert.deepEqual(
    toBalancePoints([
      { ms: ms("2026-11-20T10:00:00Z"), delta: 5 },
      { ms: ms("2026-11-20T10:14:59Z"), delta: 3 }, // same slot: merged
      { ms: ms("2026-11-20T10:15:00Z"), delta: -10 },
      { ms: ms("2026-11-21T08:00:00Z"), delta: 20 },
    ]),
    [
      [slot("2026-11-20T10:00:00Z"), 8],
      [slot("2026-11-20T10:15:00Z"), -2],
      [slot("2026-11-21T08:00:00Z"), 18],
    ]
  );
  assert.deepEqual(toBalancePoints([]), []);
});

test("toBalancePoints: an event with no time still counts, in the next point", () => {
  assert.deepEqual(
    toBalancePoints([
      { ms: null, delta: 7 },
      { ms: ms("2026-11-20T10:00:00Z"), delta: 1 },
    ]),
    [[slot("2026-11-20T10:00:00Z"), 8]]
  );
});

test("endOfDayBalances buckets by LOCAL day and carries the balance forward", () => {
  const points: BalancePoint[] = [
    // 2026-11-20 23:30 in New York (04:30 UTC on the 21st): still the 20th.
    [slot("2026-11-21T04:30:00Z"), 10],
    // 00:15 on the 21st in New York.
    [slot("2026-11-21T05:15:00Z"), 4],
    [slot("2026-11-23T15:00:00Z"), -6],
  ];
  const now = new Date(2026, 10, 25, 12); // Nov 25, noon local
  const all = endOfDayBalances(points, now, null);
  assert.deepEqual(
    all.map((d) => [d.date, d.balance]),
    [
      ["2026-11-20", 10],
      ["2026-11-21", 4],
      ["2026-11-22", 4],
      ["2026-11-23", -6],
      ["2026-11-24", -6],
      ["2026-11-25", -6],
    ]
  );
  assert.equal(all[0].ms, new Date(2026, 10, 20).getTime());
  // A range shorter than the history starts mid-way, with the carried balance.
  assert.deepEqual(
    endOfDayBalances(points, now, 3).map((d) => [d.date, d.balance]),
    [["2026-11-23", -6], ["2026-11-24", -6], ["2026-11-25", -6]]
  );
  assert.deepEqual(
    endOfDayBalances(points, now, 4).map((d) => [d.date, d.balance]),
    [["2026-11-22", 4], ["2026-11-23", -6], ["2026-11-24", -6], ["2026-11-25", -6]]
  );
  // A range longer than the history starts at the first event.
  assert.equal(endOfDayBalances(points, now, 30)[0].date, "2026-11-20");
  assert.deepEqual(endOfDayBalances([], now, 30), []);
});

test("endOfDayBalances: one point per day across a DST change", () => {
  // US DST ended 2026-11-01: that local day is 25 hours long.
  const points: BalancePoint[] = [[slot("2026-10-31T16:00:00Z"), 1]];
  const days = endOfDayBalances(points, new Date(2026, 10, 3, 9), null);
  assert.deepEqual(days.map((d) => d.date), ["2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03"]);
});

test("niceTicks: round steps that cover the data, crossing zero when it does", () => {
  assert.deepEqual(niceTicks(0, 87), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(-35, 120), [-50, 0, 50, 100, 150]);
  assert.deepEqual(niceTicks(1200, 1260), [1200, 1220, 1240, 1260]);
  // A flat series still gets a usable range.
  const flat = niceTicks(50, 50);
  assert.ok(flat[0] < 50 && flat[flat.length - 1] > 50);
  assert.deepEqual(niceTicks(0, 0), [-1, 0, 1]);
  // Small ranges never get fractional ticks (balances are whole numbers).
  assert.ok(niceTicks(0, 2).every(Number.isInteger));
  assert.ok(niceTicks(5, 5).every(Number.isInteger));
});

test("formatTick: full under 10,000, compact above, real minus sign", () => {
  assert.equal(formatTick(0), "0");
  assert.equal(formatTick(2500), "2,500");
  assert.equal(formatTick(-40), "−40");
  assert.equal(formatTick(12000), "12K");
  assert.equal(formatTick(12500), "12.5K");
  assert.equal(formatTick(-150000), "−150K");
});
