// Daily habits: mark a habit done for a date to earn its points, or mark it
// missed, which earns nothing — or, for a habit with a penalty, LOSES that many
// points — or mark it N/A ('na': the habit doesn't apply that day, so no points,
// no penalty, and it doesn't count toward the bonus); mark every applicable
// habit that counts toward the bonus done for a date to also earn the
// all-habits bonus.
//
// Dates are client-local `YYYY-MM-DD` strings (validated by the routes, see
// src/lib/dates.ts). Habit, penalty and bonus points are ordinary 'earn'
// ledger rows (source_id `habit:<id>:<date>` / `habit-miss:<id>:<date>` with
// NEGATIVE points / `habit-bonus:<date>`), so they show in Recent
// earnings/losses and count toward the balance (which may go below zero). They
// never touch processed_completions or pending_review, which belong to Todoist
// sync.
import { getDb } from "./db";
import { applyOrder, getBalance, getOrderMap } from "./queries";
import { DESCRIPTION_MAX, HABIT_NAME_MAX, HABIT_POINTS_MAX } from "./validate";

export { HABIT_NAME_MAX, HABIT_POINTS_MAX };

export const BONUS_POINTS_MAX = 100000;
export const DEFAULT_BONUS_POINTS = 10;
const BONUS_KEY = "habit_bonus_points";

// 'na' = not applicable that day: owns no ledger row and is left out of that
// date's bonus eligibility.
export type CheckStatus = "done" | "missed" | "na";

export interface Habit {
  id: number;
  name: string;
  description: string | null;
  points: number;
  // Points lost when marked missed; null = no penalty.
  penalty: number | null;
  created_at: string;
  // Whether the habit is required for the all-habits bonus (stored as 0/1).
  // A habit that doesn't count still earns and loses its own points.
  counts_toward_bonus: boolean;
}

const HABIT_COLS = `id, name, description, points, penalty, created_at, counts_toward_bonus`;

type HabitRow = Omit<Habit, "counts_toward_bonus"> & { counts_toward_bonus: number };

const toHabit = (row: HabitRow): Habit => ({
  ...row,
  counts_toward_bonus: row.counts_toward_bonus !== 0,
});

export interface HabitWeek {
  habits: Habit[];
  // points: the signed ledger amount the mark owns (+N done, -N penalty), or
  // null when it owns none (a penalty-less miss, an N/A, or a row since removed).
  checks: { habit_id: number; date: string; status: CheckStatus; points: number | null }[];
  // Bonus earned per date; points is null if its ledger row was later removed.
  bonuses: { date: string; points: number | null }[];
  bonusPoints: number;
}

export function getBonusPoints(): number {
  const row = getDb()
    .prepare(`SELECT value FROM app_settings WHERE key = ?`)
    .get(BONUS_KEY) as { value: string } | undefined;
  const n = row ? Number(row.value) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_BONUS_POINTS;
}

// Changing the bonus only affects bonuses awarded from now on; past bonus
// ledger rows keep the value captured when they were awarded.
export function setBonusPoints(points: number): { ok: true; bonusPoints: number } {
  if (!Number.isInteger(points) || points < 0 || points > BONUS_POINTS_MAX) {
    throw new RangeError(`Bonus must be an integer between 0 and ${BONUS_POINTS_MAX}`);
  }
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(BONUS_KEY, String(points));
  return { ok: true, bonusPoints: points };
}

// Active (not archived) habits in the user's drag order.
export function getActiveHabits(): Habit[] {
  const rows = getDb()
    .prepare(
      `SELECT ${HABIT_COLS} FROM habits
       WHERE archived_at IS NULL ORDER BY id ASC`
    )
    .all() as HabitRow[];
  return applyOrder(rows.map(toHabit), (h) => String(h.id), getOrderMap("habits"));
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > HABIT_NAME_MAX) {
    throw new RangeError(`Name must be 1–${HABIT_NAME_MAX} characters`);
  }
  return trimmed;
}

function checkPoints(points: number): number {
  if (!Number.isInteger(points) || points < 1 || points > HABIT_POINTS_MAX) {
    throw new RangeError(`Points must be an integer between 1 and ${HABIT_POINTS_MAX}`);
  }
  return points;
}

// null or 0 -> NULL (no penalty); otherwise an integer in [1, HABIT_POINTS_MAX].
function checkPenalty(penalty: number | null): number | null {
  if (penalty === null || penalty === 0) return null;
  if (!Number.isInteger(penalty) || penalty < 1 || penalty > HABIT_POINTS_MAX) {
    throw new RangeError(`Penalty must be an integer between 0 and ${HABIT_POINTS_MAX}`);
  }
  return penalty;
}

// Trimmed; blank -> NULL. (Routes validate with parseDescription first.)
function checkDescription(description: string | null | undefined): string | null {
  const trimmed = (description ?? "").trim();
  if (trimmed.length > DESCRIPTION_MAX) {
    throw new RangeError(`Description must be at most ${DESCRIPTION_MAX} characters`);
  }
  return trimmed === "" ? null : trimmed;
}

function getHabit(id: number): Habit {
  return toHabit(
    getDb().prepare(`SELECT ${HABIT_COLS} FROM habits WHERE id = ?`).get(id) as HabitRow
  );
}

export function createHabit(
  name: string,
  points: number,
  description: string | null = null,
  penalty: number | null = null,
  countsTowardBonus: boolean = true
): Habit {
  const values = [
    checkName(name),
    checkDescription(description),
    checkPoints(points),
    checkPenalty(penalty),
    countsTowardBonus ? 1 : 0,
  ];
  const id = Number(
    getDb()
      .prepare(
        `INSERT INTO habits (name, description, points, penalty, counts_toward_bonus)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(...values).lastInsertRowid
  );
  return getHabit(id);
}

export interface HabitUpdate {
  name?: string;
  description?: string | null;
  points?: number;
  penalty?: number | null; // null or 0 clears it
  counts_toward_bonus?: boolean;
}

export interface HabitEditResult {
  habit: Habit;
  // Whether `today` has a bonus after the edit, or null when it wasn't
  // recomputed (no `today` given, or the bonus flag didn't change).
  bonus: boolean | null;
  newBalance: number;
}

// Edit an active habit (only the fields given). Points and penalty changes
// apply to FUTURE marks only: ledger rows already earned or lost keep their
// value. Changing counts_toward_bonus doesn't rewrite past bonuses either,
// except for `today` (the client's local date, validated by the route): when
// the flag actually changes and `today` is given, that date's bonus is
// recomputed in the same transaction so the toggle takes effect at once. Any
// other date picks the new flag up the next time a mark on it changes.
// Returns null if there is no such active habit.
export function editHabit(
  id: number,
  update: HabitUpdate,
  today?: string
): HabitEditResult | null {
  const sets: string[] = [];
  const values: (string | number | null)[] = [];
  if (update.name !== undefined) {
    sets.push("name = ?");
    values.push(checkName(update.name));
  }
  if (update.description !== undefined) {
    sets.push("description = ?");
    values.push(checkDescription(update.description));
  }
  if (update.points !== undefined) {
    sets.push("points = ?");
    values.push(checkPoints(update.points));
  }
  if (update.penalty !== undefined) {
    sets.push("penalty = ?");
    values.push(checkPenalty(update.penalty));
  }
  if (update.counts_toward_bonus !== undefined) {
    if (typeof update.counts_toward_bonus !== "boolean") {
      throw new RangeError("counts_toward_bonus must be a boolean");
    }
    sets.push("counts_toward_bonus = ?");
    values.push(update.counts_toward_bonus ? 1 : 0);
  }
  const db = getDb();
  const tx = db.transaction((): HabitEditResult | null => {
    const before = db
      .prepare(`SELECT counts_toward_bonus FROM habits WHERE id = ? AND archived_at IS NULL`)
      .get(id) as { counts_toward_bonus: number } | undefined;
    if (!before) return null;
    if (sets.length > 0) {
      db.prepare(`UPDATE habits SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    }
    const habit = getHabit(id);
    const flagChanged =
      update.counts_toward_bonus !== undefined &&
      habit.counts_toward_bonus !== (before.counts_toward_bonus !== 0);
    const bonus = flagChanged && today !== undefined ? recomputeBonus(today) : null;
    return { habit, bonus, newBalance: getBalance() };
  });
  return tx();
}

// editHabit without the bonus recompute, for callers that only need the habit.
export function updateHabit(id: number, update: HabitUpdate): Habit | null {
  return editHabit(id, update)?.habit ?? null;
}

// Soft delete. Past checks, bonuses and ledger rows are left exactly as they
// are, and no bonus is recomputed. Returns false if no such active habit.
export function archiveHabit(id: number): boolean {
  return (
    getDb()
      .prepare(
        `UPDATE habits SET archived_at = datetime('now')
         WHERE id = ? AND archived_at IS NULL`
      )
      .run(id).changes > 0
  );
}

// Active habits plus their checks and the bonuses within [from, to].
export function getHabitWeek(from: string, to: string): HabitWeek {
  const db = getDb();
  const checks = db
    .prepare(
      `SELECT c.habit_id, c.date, c.status, l.points FROM habit_checks c
       JOIN habits h ON h.id = c.habit_id
       LEFT JOIN ledger l ON l.id = c.ledger_id AND l.type = 'earn'
       WHERE h.archived_at IS NULL AND c.date BETWEEN ? AND ?
       ORDER BY c.date, c.habit_id`
    )
    .all(from, to) as HabitWeek["checks"];
  const bonuses = db
    .prepare(
      `SELECT b.date, l.points FROM habit_bonus b
       LEFT JOIN ledger l ON l.id = b.ledger_id AND l.type = 'earn'
       WHERE b.date BETWEEN ? AND ? ORDER BY b.date`
    )
    .all(from, to) as { date: string; points: number | null }[];
  return { habits: getActiveHabits(), checks, bonuses, bonusPoints: getBonusPoints() };
}

export type SetHabitStatusResult =
  | { found: false }
  | {
      found: true;
      status: CheckStatus | null;
      bonus: boolean;
      newBalance: number;
    };

// Set a habit's mark for a date: "done" (earns its points), "missed" (earns
// nothing, or loses the habit's penalty when it has one), "na" (not applicable:
// no ledger row, and excluded from the bonus) or null (clear).
//
// Each mark owns at most one ledger row (habit_checks.ledger_id): the +points
// row for done, the -penalty row for a penalised miss. Any CHANGE of status
// first drops the row the old mark owned (tolerating it already being removed
// from the dashboard), then creates the row for the new status, so however
// often a cell is cycled the balance only ever reflects its current mark.
// Setting the status it already has is a no-op (idempotent, no duplicate rows,
// and the captured amount is kept). The amount is captured when the mark is
// made: editing points or penalty later never rewrites existing rows. Runs in
// one transaction together with the bonus recompute for that date.
export function setHabitStatus(
  habitId: number,
  date: string,
  status: CheckStatus | null
): SetHabitStatusResult {
  const db = getDb();
  const tx = db.transaction((): SetHabitStatusResult => {
    const habit = db
      .prepare(
        `SELECT id, name, points, penalty FROM habits WHERE id = ? AND archived_at IS NULL`
      )
      .get(habitId) as
      | { id: number; name: string; points: number; penalty: number | null }
      | undefined;
    if (!habit) return { found: false };

    const check = db
      .prepare(`SELECT status, ledger_id FROM habit_checks WHERE habit_id = ? AND date = ?`)
      .get(habitId, date) as { status: CheckStatus; ledger_id: number | null } | undefined;

    if ((check?.status ?? null) !== status) {
      // The owned ledger row may already be gone (removed from the dashboard).
      if (check?.ledger_id != null) {
        db.prepare(`DELETE FROM ledger WHERE id = ? AND type = 'earn'`).run(check.ledger_id);
      }
      const record = (points: number, sourceId: string, description: string) =>
        db
          .prepare(
            `INSERT INTO ledger (type, points, source_id, description)
             VALUES ('earn', ?, ?, ?)`
          )
          .run(points, sourceId, description).lastInsertRowid;

      let ledgerId: number | bigint | null = null;
      if (status === "done") {
        ledgerId = record(habit.points, `habit:${habit.id}:${date}`, `Habit: ${habit.name}`);
      } else if (status === "missed" && habit.penalty != null && habit.penalty > 0) {
        ledgerId = record(
          -habit.penalty,
          `habit-miss:${habit.id}:${date}`,
          `Missed habit: ${habit.name}`
        );
      }

      if (status === null) {
        db.prepare(`DELETE FROM habit_checks WHERE habit_id = ? AND date = ?`).run(habitId, date);
      } else {
        db.prepare(
          `INSERT INTO habit_checks (habit_id, date, ledger_id, status) VALUES (?, ?, ?, ?)
           ON CONFLICT(habit_id, date)
           DO UPDATE SET status = excluded.status, ledger_id = excluded.ledger_id`
        ).run(habitId, date, ledgerId, status);
      }
    }

    const bonus = recomputeBonus(date);
    return { found: true, status, bonus, newBalance: getBalance() };
  });
  return tx();
}

// Award or revoke the all-habits bonus for one date. Eligible habits are the
// active ones that count toward the bonus (counts_toward_bonus = 1) and were
// created on or before that date, minus any marked 'na' for it;
// at least one must remain and every one must be marked 'done' (a 'missed' or
// unmarked habit blocks the bonus; all-N/A means no bonus). NOTE: created_at is a UTC
// timestamp while `date` is the user's local date, so a habit added late in a
// US evening (already the next day in UTC) is not required for that evening's
// bonus — a lenient edge, accepted for simplicity. Returns whether a bonus row
// exists for the date afterwards. Must run inside the caller's transaction.
function recomputeBonus(date: string): boolean {
  const db = getDb();
  const { eligible, checked } = db
    .prepare(
      `SELECT COUNT(*) AS eligible,
              COUNT(CASE WHEN c.status = 'done' THEN 1 END) AS checked
       FROM habits h
       LEFT JOIN habit_checks c
         ON c.habit_id = h.id AND c.date = ?
       WHERE h.archived_at IS NULL AND h.counts_toward_bonus = 1
         AND date(h.created_at) <= ?
         AND c.status IS NOT 'na'`
    )
    .get(date, date) as { eligible: number; checked: number };
  const allDone = eligible > 0 && checked === eligible;

  const existing = db
    .prepare(`SELECT ledger_id FROM habit_bonus WHERE date = ?`)
    .get(date) as { ledger_id: number | null } | undefined;

  if (allDone) {
    if (existing) return true; // already awarded; keep its captured value
    const points = getBonusPoints();
    if (points <= 0) return false; // bonus switched off
    const ledgerId = db
      .prepare(
        `INSERT INTO ledger (type, points, source_id, description)
         VALUES ('earn', ?, ?, ?)`
      )
      .run(points, `habit-bonus:${date}`, `All habits done (${date})`).lastInsertRowid;
    db.prepare(`INSERT INTO habit_bonus (date, ledger_id) VALUES (?, ?)`).run(date, ledgerId);
    return true;
  }

  if (existing) {
    if (existing.ledger_id != null) {
      db.prepare(`DELETE FROM ledger WHERE id = ? AND type = 'earn'`).run(existing.ledger_id);
    }
    db.prepare(`DELETE FROM habit_bonus WHERE date = ?`).run(date);
  }
  return false;
}
