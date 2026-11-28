"use client";

import { useEffect, useState } from "react";
import { formatWhen, parseTimestamp } from "@/lib/timestamps";

// A stored UTC timestamp shown in the VIEWER's timezone ("Today, 2:15 PM").
// The dashboard is server-rendered in UTC, so the text is filled in after
// mount: the server and the first client render both show a placeholder, which
// keeps hydration consistent. Re-formats on `todoist:synced` so "Today" rolls
// over at local midnight on a tab left open. Renders nothing when `value`
// isn't a timestamp.
export default function LocalTime({ value }: { value: string }) {
  const date = parseTimestamp(value);
  const ms = date?.getTime() ?? null;
  const [text, setText] = useState<{ when: string; full: string } | null>(null);

  useEffect(() => {
    if (ms === null) return;
    const update = () => {
      const d = new Date(ms);
      setText({
        when: formatWhen(d, new Date()),
        full: d.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" }),
      });
    };
    update();
    window.addEventListener("todoist:synced", update);
    return () => window.removeEventListener("todoist:synced", update);
  }, [ms]);

  if (!date) return null;
  return (
    <time dateTime={date.toISOString()} title={text?.full}>
      {/* A no-break space holds the line's height until the text arrives. */}
      {text?.when ?? " "}
    </time>
  );
}
