// Unit tests for the legacy description-suffix stripper and habit-row dates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { earningTitle } from "./earningSource.ts";

test("manual-review suffix is stripped", () => {
  assert.equal(earningTitle("Take out the trash (manual review)"), "Take out the trash");
});

test("pre-assigned suffix is stripped", () => {
  assert.equal(earningTitle("Book flights (pre-assigned)"), "Book flights");
});

test("trailing label list is stripped (single and multiple)", () => {
  assert.equal(earningTitle("Do dishes [chores]"), "Do dishes");
  assert.equal(earningTitle("Ship feature [work, urgent]"), "Ship feature");
});

test("no recognizable suffix -> unchanged", () => {
  assert.equal(earningTitle("Plain task"), "Plain task");
  assert.equal(earningTitle("Habit: Stretch"), "Habit: Stretch");
});

test("null description is handled", () => {
  assert.equal(earningTitle(null), "");
});

test("only the trailing bracket group is stripped; earlier brackets stay", () => {
  assert.equal(earningTitle("Fix bug [v2] in parser [work]"), "Fix bug [v2] in parser");
});

test("empty bracket group is not treated as a label list", () => {
  assert.equal(earningTitle("Weird title []"), "Weird title []");
});

test("done habit row gets its date from source_id", () => {
  assert.equal(earningTitle("Habit: Read", "habit:3:2026-12-01"), "Habit: Read (2026-12-01)");
});

test("missed habit (penalty) row gets its date from source_id", () => {
  assert.equal(
    earningTitle("Missed habit: Floss", "habit-miss:12:2026-11-28"),
    "Missed habit: Floss (2026-11-28)"
  );
});

test("a habit title already ending with that date is not doubled", () => {
  assert.equal(
    earningTitle("Habit: Read (2026-12-01)", "habit:3:2026-12-01"),
    "Habit: Read (2026-12-01)"
  );
  // A different trailing date is the habit's name, not ours: the real date is still added.
  assert.equal(
    earningTitle("Habit: Read (2025-01-01)", "habit:3:2026-12-01"),
    "Habit: Read (2025-01-01) (2026-12-01)"
  );
});

test("the all-habits bonus row is untouched (its description already has the date)", () => {
  assert.equal(
    earningTitle("All habits done (2026-12-01)", "habit-bonus:2026-12-01"),
    "All habits done (2026-12-01)"
  );
});

test("non-habit source ids are untouched", () => {
  assert.equal(earningTitle("Book flights (pre-assigned)", "8123456789"), "Book flights");
  assert.equal(earningTitle("Plain task", "c1"), "Plain task");
});

test("malformed habit-like source ids are untouched", () => {
  for (const sid of [
    "habit:3",
    "habit:abc:2026-12-01",
    "habit:3:2026-12-1",
    "habit:3:2026-12-01:x",
    " habit:3:2026-12-01",
    "habit-missed:3:2026-12-01",
    "habit::2026-12-01",
    "xhabit:3:2026-12-01",
  ]) {
    assert.equal(earningTitle("Habit: Read", sid), "Habit: Read", sid);
  }
});

test("null or absent source id leaves the title as is", () => {
  assert.equal(earningTitle("Habit: Read", null), "Habit: Read");
  assert.equal(earningTitle("Habit: Read"), "Habit: Read");
  assert.equal(earningTitle(null, null), "");
});
