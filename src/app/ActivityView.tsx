"use client";

import { useEffect, useState, type ReactNode } from "react";

// The dashboard's activity lists, shown either as the two separate lists
// (Recent earnings/losses, Spending & adjustments) or as one combined,
// chronological "All activity" list. The lists themselves are rendered on
// the server (page.tsx) and passed in; this only picks which to show.
//
// The choice is kept in localStorage, read after mount (the server always
// renders "separate", so hydration matches). State survives the dashboard's
// router.refresh() on every sync because this component stays mounted.

type Mode = "separate" | "combined";
const STORAGE_KEY = "todoist-points:activity-view";

export default function ActivityView({
  earnings,
  history,
  combined,
}: {
  earnings: ReactNode;
  history: ReactNode;
  combined: ReactNode;
}) {
  const [mode, setMode] = useState<Mode>("separate");

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === "combined") setMode("combined");
    } catch {
      // Storage blocked (private mode): stay on the default.
    }
  }, []);

  function choose(next: Mode) {
    setMode(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Not persisted; the choice still applies until reload.
    }
  }

  const toggle = (
    <div
      role="group"
      aria-label="Activity view"
      className="flex shrink-0 rounded-lg border border-slate-700 p-0.5"
    >
      {(
        [
          ["separate", "Separate"],
          ["combined", "Combined"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          onClick={() => choose(value)}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium sm:py-1 ${
            mode === value ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const heading = (title: string, withToggle: boolean) => (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {withToggle && toggle}
    </div>
  );

  if (mode === "combined") {
    return (
      <section>
        {heading("All activity", true)}
        {combined}
      </section>
    );
  }
  return (
    <>
      <section>
        {heading("Recent earnings/losses", true)}
        {earnings}
      </section>
      <section>
        {heading("Spending & adjustments", false)}
        {history}
      </section>
    </>
  );
}
