// Behaviour tests for when a ledger row happened (ledger.occurred_at) and how
// the dashboard reads it, on a real throwaway DB.
import "../test-support/hooks.ts";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const q = await import("./queries.ts");
const { getDb } = await import("./db.ts");
const { setHabitStatus, createHabit } = await import("./habits.ts");

beforeEach(() => {
  getDb().exec(
    `DELETE FROM ledger; DELETE FROM pending_review; DELETE FROM processed_completions;
     DELETE FROM habits; DELETE FROM habit_checks; DELETE FROM habit_bonus;
     DELETE FROM balance_adjustments;`
  );
});

test("awarding a review item stores its completion time as occurred_at", () => {
  getDb()
    .prepare(`INSERT INTO pending_review (completion_id, content, completed_at) VALUES (?, ?, ?)`)
    .run("c1", "File taxes", "2026-11-25T14:15:00.123456Z");
  q.awardPendingReview("c1", 30);
  assert.deepEqual(
    getDb().prepare(`SELECT points, source_id, occurred_at FROM ledger`).get(),
    { points: 30, source_id: "c1", occurred_at: "2026-11-25T14:15:00.123456Z" }
  );
  assert.equal(q.getStats().recentEarnings[0].at, "2026-11-25T14:15:00.123456Z");
});

test("a review item with no completion time leaves occurred_at NULL (falls back to created_at)", () => {
  getDb().prepare(`INSERT INTO pending_review (completion_id, content) VALUES ('c2', 'Old item')`).run();
  q.awardPendingReview("c2", 3);
  const row = getDb().prepare(`SELECT created_at, occurred_at FROM ledger`).get() as {
    created_at: string; occurred_at: string | null;
  };
  assert.equal(row.occurred_at, null);
  assert.equal(q.getStats().recentEarnings[0].at, row.created_at);
});

test("recentEarnings[].at uses occurred_at when set, else created_at (habit rows)", () => {
  const habit = createHabit("Stretch", 5);
  setHabitStatus(habit.id, "2026-11-27", "done");
  getDb()
    .prepare(
      `INSERT INTO ledger (type, points, source_id, description, created_at, occurred_at)
       VALUES ('earn', 8, 't9', 'Book flights (pre-assigned)', '2026-11-28 09:00:00', '2026-11-27T22:10:00Z')`
    )
    .run();
  const [flights, stretch] = q.getStats().recentEarnings;
  assert.equal(flights.title, "Book flights");
  assert.equal(flights.at, "2026-11-27T22:10:00Z");
  const habitRow = getDb()
    .prepare(`SELECT created_at, occurred_at FROM ledger WHERE description = 'Habit: Stretch'`)
    .get() as { created_at: string; occurred_at: string | null };
  assert.equal(habitRow.occurred_at, null);
  assert.equal(stretch.title, "Habit: Stretch (2026-11-27)");
  assert.equal(stretch.at, habitRow.created_at);
  assert.match(stretch.at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test("a habit ticked or missed for a past day shows that day in its recent-earnings title", () => {
  const read = createHabit("Read", 5);
  const floss = createHabit("Floss", 4, null, 3);
  // Ticked today (the row is created now), but for days in the past.
  setHabitStatus(read.id, "2026-11-25", "done");
  setHabitStatus(floss.id, "2026-11-24", "missed");
  const titles = q.getStats().recentEarnings.map((e) => [e.title, e.points]);
  assert.deepEqual(titles, [
    ["Missed habit: Floss (2026-11-24)", -3],
    ["Habit: Read (2026-11-25)", 5],
  ]);
  // The stored description is unchanged: the date is derived at read time.
  assert.deepEqual(
    getDb().prepare(`SELECT description FROM ledger ORDER BY id`).all().map((r) => (r as { description: string }).description),
    ["Habit: Read", "Missed habit: Floss"]
  );
});

// ---- balance history (dashboard chart) --------------------------------------

const { SLOT_MS } = await import("./balanceHistory.ts");
const slotOf = (iso: string) => Math.floor(Date.parse(iso) / SLOT_MS);

function ledger(type: "earn" | "redeem", points: number, createdAt: string, occurredAt: string | null = null) {
  getDb()
    .prepare(`INSERT INTO ledger (type, points, description, created_at, occurred_at) VALUES (?, ?, 'x', ?, ?)`)
    .run(type, points, createdAt, occurredAt);
}
function adjust(delta: number, createdAt: string) {
  getDb().prepare(`INSERT INTO balance_adjustments (delta, note, created_at) VALUES (?, 'n', ?)`).run(delta, createdAt);
}

test("balance history: time-ordered running balance whose last point equals getBalance()", () => {
  // Inserted out of order, in every stored timestamp format.
  ledger("earn", 30, "2026-11-25 09:00:00");
  ledger("redeem", -50, "2026-11-22 18:00:00");
  // Awarded on the 26th but completed on the 21st (occurred_at wins).
  ledger("earn", 40, "2026-11-26 08:00:00", "2026-11-21T14:15:00.123456Z");
  ledger("earn", -8, "2026-11-23 07:30:00"); // a penalty
  adjust(100, "2026-11-20 12:00:00");
  ledger("earn", 5, "2026-11-24 10:00:00", "2026-11-24T05:00:00-05:00"); // 10:00 UTC
  adjust(-17, "2026-11-24 10:05:00"); // same 15-min slot as the row above

  const points = q.getBalanceHistory();
  assert.deepEqual(points, [
    [slotOf("2026-11-20T12:00:00Z"), 100],
    [slotOf("2026-11-21T14:15:00Z"), 140],
    [slotOf("2026-11-22T18:00:00Z"), 90],
    [slotOf("2026-11-23T07:30:00Z"), 82],
    [slotOf("2026-11-24T10:00:00Z"), 70],
    [slotOf("2026-11-25T09:00:00Z"), 100],
  ]);
  assert.equal(points[points.length - 1][1], q.getBalance());
  assert.equal(q.getBalance(), 100);
});

test("balance history: ISO and SQLite times on the same day sort by real time", () => {
  // As strings "2026-11-24T09:00:00Z" sorts AFTER "2026-11-24 10:00:00".
  ledger("earn", 1, "2026-11-24 10:00:00");
  ledger("earn", 10, "2026-11-25 00:00:00", "2026-11-24T09:00:00Z");
  assert.deepEqual(q.getBalanceHistory(), [
    [slotOf("2026-11-24T09:00:00Z"), 10],
    [slotOf("2026-11-24T10:00:00Z"), 11],
  ]);
});

test("balance history: a junk occurred_at falls back to created_at; empty DB is empty", () => {
  assert.deepEqual(q.getBalanceHistory(), []);
  ledger("earn", 3, "2026-11-24 10:00:00", "not a time");
  assert.deepEqual(q.getBalanceHistory(), [[slotOf("2026-11-24T10:00:00Z"), 3]]);
});

test("balance history: penalties and set-balance through the app's own writes", () => {
  const habit = createHabit("Floss", 4, null, 6);
  setHabitStatus(habit.id, "2026-11-27", "missed"); // -6, the balance goes negative
  q.setBalance(25);
  setHabitStatus(habit.id, "2026-11-28", "done"); // +4 (no bonus: created after that date)
  const points = q.getBalanceHistory();
  // Written within the same second, they share a slot: one point, the total.
  assert.equal(points[points.length - 1][1], q.getBalance());
  assert.equal(q.getBalance(), 25 + 4);
});
