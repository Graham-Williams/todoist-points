import type { HistoryEntry, RecentEarning } from "@/lib/queries";
import { formatSignedPoints } from "@/lib/points";
import EarningControls from "./EarningControls";
import LocalTime from "./LocalTime";

// The dashboard's activity rows, shared by the separate lists (Recent
// earnings/losses, Spending & adjustments) and the combined "All activity"
// list. Rendered on the server. `showKind` adds a small text label naming
// the kind of row, so the combined list never relies on colour to tell an
// earning from a redemption or an adjustment.

function KindLabel({ children }: { children: string }) {
  return (
    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
      {children}
    </span>
  );
}

export function EarningRow({ e, showKind = false }: { e: RecentEarning; showKind?: boolean }) {
  // A loss (missed-habit penalty) is marked three ways, so it never depends
  // on colour alone: a red-tinted row, a "Loss" pill, and a "−" amount.
  const loss = e.points < 0;
  return (
    <li
      className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${
        loss ? "bg-rose-950/40" : ""
      }`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {loss ? (
            <span className="shrink-0 rounded-full border border-rose-700 bg-rose-900/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-200">
              Loss
            </span>
          ) : (
            showKind && <KindLabel>Earned</KindLabel>
          )}
          <span className="min-w-0 break-words text-sm text-slate-200">{e.title}</span>
        </div>
        {/* When it happened: the Todoist completion time for a task, else
            when it was awarded or ticked. */}
        <div className="mt-1 whitespace-nowrap text-xs text-slate-500">
          <LocalTime value={e.at} />
        </div>
      </div>
      <div className="flex items-center gap-3 sm:shrink-0">
        <span
          className={`shrink-0 whitespace-nowrap font-semibold ${
            loss ? "text-rose-400" : "text-emerald-400"
          }`}
        >
          {formatSignedPoints(e.points)}
        </span>
        <EarningControls id={e.id} points={e.points} />
      </div>
    </li>
  );
}

export function HistoryRow({ e, showKind = false }: { e: HistoryEntry; showKind?: boolean }) {
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {showKind && <KindLabel>{e.kind === "adjust" ? "Adjustment" : "Spent"}</KindLabel>}
          <span className="min-w-0 break-words text-sm text-slate-200">
            {e.description ?? (e.kind === "adjust" ? "Balance adjustment" : "Redemption")}
          </span>
        </div>
        <div className="mt-1 whitespace-nowrap text-xs text-slate-500">
          <LocalTime value={e.created_at} />
        </div>
      </div>
      <span
        className={`shrink-0 whitespace-nowrap font-semibold ${
          e.kind === "redeem"
            ? "text-rose-400"
            : e.points >= 0
              ? "text-sky-400"
              : "text-amber-400"
        }`}
      >
        {e.points > 0 ? `+${e.points}` : e.points}
      </span>
    </li>
  );
}
