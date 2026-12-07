import { NextResponse } from "next/server";
import { isDateInCheckWindow, isValidDateStr } from "@/lib/dates";
import { archiveHabit, editHabit } from "@/lib/habits";
import { parseHabitInput, parseId } from "@/lib/validate";

type Ctx = { params: Promise<{ id: string }> };

// PATCH { name?, description?, points?, penalty?, counts_toward_bonus?, today? }:
// edit an active habit (same validation as create; at least one habit field;
// penalty null or 0 clears it). Points and penalty changes apply to future
// marks only — ledger rows already earned or lost keep their value. `today`
// (optional) is the client's LOCAL date, bounded like a check date: when
// counts_toward_bonus actually changes, that date's bonus is recomputed at
// once (past dates are left alone). Returns { ok, habit, bonus, newBalance }:
// bonus is whether `today` has a bonus now, or null if it wasn't recomputed.
// 404 for unknown/archived.
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const id = parseId((await params).id);
    if (id === null) {
      return NextResponse.json({ error: "id must be a positive integer" }, { status: 400 });
    }
    const body = await req.json().catch(() => null);
    const parsed = parseHabitInput(body, true);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const today = (body as { today?: unknown }).today;
    if (today !== undefined && (!isValidDateStr(today) || !isDateInCheckWindow(today))) {
      return NextResponse.json(
        { error: "today must be a recent date (YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    const result = editHabit(id, parsed.value, today);
    if (!result) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({
      ok: true,
      habit: result.habit,
      bonus: result.bonus,
      newBalance: result.newBalance,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to update habit" }, { status: 500 });
  }
}

// DELETE: remove (archive) a habit. Its past checks and earned points stay.
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const id = parseId((await params).id);
    if (id === null) {
      return NextResponse.json({ error: "id must be a positive integer" }, { status: 400 });
    }
    if (!archiveHabit(id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to remove habit" }, { status: 500 });
  }
}
