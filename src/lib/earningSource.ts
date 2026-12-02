// Earning title cleanup for display.
//
// Older ledger rows bake the earning's provenance into a description suffix
// (written by earlier versions of sync and of the review award):
//
//   "<content> (manual review)"   -> awarded from the review queue by hand
//   "<content> (pre-assigned)"    -> a since-removed upcoming-task override
//   "<content> [label1, label2]"  -> a since-removed label-points auto award
//
// The dashboard shows just the task title, so this strips any one of those
// suffixes off. Parsing at read time keeps every EXISTING ledger row rendering
// cleanly with no migration. Pure and DB-free (unit-tested under node --test).
//
// Habit rows ("Habit: <name>" / "Missed habit: <name>") don't carry their date
// in the description, so when the row's source_id is `habit:<id>:<YYYY-MM-DD>`
// (done) or `habit-miss:<id>:<YYYY-MM-DD>` (penalty), " (<date>)" is appended,
// matching the all-habits bonus row ("All habits done (<date>)"). The date is
// derived from source_id at read time, so existing rows show it with no
// migration. Every other source_id (the bonus's `habit-bonus:<date>`, Todoist
// completion ids, NULL) leaves the title as is.

const SUFFIXES = [" (manual review)", " (pre-assigned)"];
// A trailing " [ ... ]" with no nested brackets — the label list appended by the
// old sync. Anchored to the end so brackets earlier in a title are left alone.
const LABEL_RE = /\s\[([^[\]]*[^\s[\]][^[\]]*)\]$/;

// Exact shape of a habit done/missed source_id; group 2 is the habit's date.
const HABIT_SOURCE_RE = /^habit(-miss)?:\d+:(\d{4}-\d{2}-\d{2})$/;

export function earningTitle(
  description: string | null,
  sourceId?: string | null
): string {
  const title = stripSuffix(description ?? "");
  const m = sourceId ? sourceId.match(HABIT_SOURCE_RE) : null;
  if (!m) return title;
  const dateSuffix = ` (${m[2]})`;
  return title.endsWith(dateSuffix) ? title : title + dateSuffix;
}

function stripSuffix(raw: string): string {
  for (const suffix of SUFFIXES) {
    if (raw.endsWith(suffix)) return raw.slice(0, -suffix.length);
  }
  const m = raw.match(LABEL_RE);
  if (m && m[1].split(",").some((s) => s.trim() !== "")) {
    return raw.slice(0, m.index);
  }
  return raw;
}
