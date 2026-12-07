"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  RANGES,
  endOfDayBalances,
  formatTick,
  niceTicks,
  type BalancePoint,
  type RangeKey,
} from "@/lib/balanceHistory";
import { formatPoints, formatSignedPoints } from "@/lib/points";

// Hand-rolled SVG line chart of the end-of-day balance (no chart library).
// The server sends compact running-balance points (see balanceHistory.ts);
// days are bucketed HERE, in the viewer's timezone. The dashboard is
// server-rendered in UTC, so nothing date-dependent renders until mount (the
// frame keeps its height meanwhile, so nothing jumps).

// Tailwind slate/emerald/rose, as hex for SVG attributes.
const GAIN = "#34d399"; // emerald-400 (the Balance card's colour)
const LOSS = "#fb7185"; // rose-400 (negative balances everywhere else)
const GRID = "#1e293b"; // slate-800
const ZERO = "#94a3b8"; // slate-400
const AXIS_TEXT = "#64748b"; // slate-500
const SURFACE = "#0f172a"; // slate-900

const PAD = { top: 10, right: 12, bottom: 26 };

function fullDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function shortDate(ms: number, withYear: boolean): string {
  return new Date(ms).toLocaleDateString(
    undefined,
    withYear ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }
  );
}

export default function BalanceChart({ points }: { points: BalancePoint[] }) {
  const [range, setRange] = useState<RangeKey>("30D");
  // "Now" is only known in the browser; refreshed on every sync so the last
  // day rolls over at local midnight on an open tab.
  const [now, setNow] = useState<Date | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const gradientId = `balance-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    window.addEventListener("todoist:synced", update);
    return () => window.removeEventListener("todoist:synced", update);
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rangeDef = RANGES.find((r) => r.key === range)!;
  const days = useMemo(
    () => (now ? endOfDayBalances(points, now, rangeDef.days) : []),
    [points, now, rangeDef.days]
  );
  const n = days.length;
  const activeIdx = active === null || n === 0 ? null : Math.min(active, n - 1);

  // Scales.
  const values = days.map((d) => d.balance);
  const ticks = n > 0 ? niceTicks(Math.min(...values), Math.max(...values)) : [];
  const lo = ticks[0] ?? 0;
  const hi = ticks[ticks.length - 1] ?? 1;
  const tickLabels = ticks.map(formatTick);
  const left = Math.max(...tickLabels.map((t) => t.length), 1) * 7 + 10;
  const plotW = Math.max(0, size.w - left - PAD.right);
  const plotH = Math.max(0, size.h - PAD.top - PAD.bottom);
  const x = (i: number) => left + (n <= 1 ? plotW : (i / (n - 1)) * plotW);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * plotH;
  const crossesZero = lo < 0 && hi > 0;
  // Area wash and colour split are measured from zero (or the nearest edge).
  const baseY = y(Math.min(Math.max(0, lo), hi));
  const zeroOffset = Math.min(1, Math.max(0, (y(0) - PAD.top) / (plotH || 1)));

  const line = days.map((d, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(d.balance)}`).join("");
  const area = n > 1 ? `${line}L${x(n - 1)},${baseY}L${x(0)},${baseY}Z` : "";

  // A handful of x labels that don't collide; the last day always gets one.
  const spanDays = n > 0 ? (days[n - 1].ms - days[0].ms) / 86400000 : 0;
  const withYear = spanDays > 120;
  const labelGap = withYear ? 90 : 64; // px between label centres
  const maxLabels = Math.max(2, Math.floor(plotW / labelGap));
  const xLabelIdx: number[] = [];
  if (n === 1) xLabelIdx.push(0);
  else if (n > 1) {
    const step = Math.max(1, Math.ceil((n - 1) / (maxLabels - 1)));
    for (let i = 0; i < n - 1; i += step) xLabelIdx.push(i);
    // Drop the label before the last one if the two would touch.
    while (xLabelIdx.length > 1 && x(n - 1) - x(xLabelIdx[xLabelIdx.length - 1]) < labelGap) {
      xLabelIdx.pop();
    }
    xLabelIdx.push(n - 1);
  }

  const first = days[0];
  const last = days[n - 1];
  const historyShorter = n > 0 && rangeDef.days !== null && n < rangeDef.days;
  const phrase = !first
    ? rangeDef.label
    : historyShorter || rangeDef.days === null
      ? `since ${shortDate(first.ms, false)}${
          new Date(first.ms).getFullYear() !== now?.getFullYear()
            ? `, ${new Date(first.ms).getFullYear()}`
            : ""
        }`
      : `over the ${rangeDef.label}`;
  const summary =
    first && last
      ? `Balance ${phrase}, from ${formatPoints(first.balance)} to ${formatPoints(last.balance)}`
      : "No balance history yet";

  function pick(clientX: number) {
    const svg = wrapRef.current?.querySelector("svg");
    if (!svg || n === 0) return;
    const px = clientX - svg.getBoundingClientRect().left;
    const i = n === 1 ? 0 : Math.round(((px - left) / (plotW || 1)) * (n - 1));
    setActive(Math.min(n - 1, Math.max(0, i)));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (n === 0) return;
    const cur = activeIdx ?? n - 1;
    const next =
      e.key === "ArrowLeft" ? cur - 1
      : e.key === "ArrowRight" ? cur + 1
      : e.key === "Home" ? 0
      : e.key === "End" ? n - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    setActive(Math.min(n - 1, Math.max(0, next)));
  }

  const ready = now !== null && size.w > 0;
  const tip = activeIdx !== null ? days[activeIdx] : null;
  const tipX = activeIdx !== null ? x(activeIdx) : 0;
  const tipY = tip ? y(tip.balance) : 0;
  const colorAt = (v: number) => (v < 0 ? LOSS : GAIN);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Balance over time</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {ready && first && last ? (
              <>
                {formatPoints(first.balance)} → {formatPoints(last.balance)}{" "}
                <span className="whitespace-nowrap">
                  ({formatSignedPoints(last.balance - first.balance)} {phrase})
                </span>
              </>
            ) : (
              " "
            )}
          </p>
        </div>
        <div
          role="group"
          aria-label="Chart range"
          className="flex shrink-0 rounded-lg border border-slate-700 p-0.5"
        >
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => {
                setRange(r.key);
                setActive(null);
              }}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium sm:py-1 ${
                range === r.key
                  ? "bg-slate-700 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {r.key}
            </button>
          ))}
        </div>
      </div>

      {/* The container's height includes the x-axis band. */}
      <div
        ref={wrapRef}
        tabIndex={ready && n > 0 ? 0 : -1}
        role="group"
        aria-label="Balance chart: use the arrow keys to read each day"
        onKeyDown={onKeyDown}
        onFocus={() => setActive((a) => a ?? (n > 0 ? n - 1 : null))}
        onBlur={() => setActive(null)}
        className="relative mt-3 h-52 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:h-60"
      >
        {ready && n === 0 && (
          <div className="flex h-full items-center justify-center px-4 text-center text-sm text-slate-500">
            No history yet. Earn or spend points and your balance shows up here.
          </div>
        )}
        {ready && n > 0 && (
          <svg
            width={size.w}
            height={size.h}
            role="img"
            aria-label={summary}
            className="block select-none"
          >
            <defs>
              <linearGradient
                id={gradientId}
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1={PAD.top}
                x2="0"
                y2={PAD.top + plotH}
              >
                <stop offset={zeroOffset} stopColor={GAIN} />
                <stop offset={zeroOffset} stopColor={LOSS} />
              </linearGradient>
            </defs>

            {/* Gridlines + y labels. */}
            {ticks.map((t, k) => (
              <g key={t}>
                <line
                  x1={left}
                  x2={left + plotW}
                  y1={y(t)}
                  y2={y(t)}
                  stroke={t === 0 && crossesZero ? ZERO : GRID}
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                <text
                  x={left - 6}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize={11}
                  fill={t === 0 && crossesZero ? ZERO : AXIS_TEXT}
                  fontWeight={t === 0 && crossesZero ? 600 : 400}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {tickLabels[k]}
                </text>
              </g>
            ))}

            {/* X labels. */}
            {xLabelIdx.map((i, k) => (
              <text
                key={i}
                x={x(i)}
                y={PAD.top + plotH + 17}
                textAnchor={
                  n === 1 ? "end" : k === 0 ? "start" : k === xLabelIdx.length - 1 ? "end" : "middle"
                }
                fontSize={11}
                fill={AXIS_TEXT}
              >
                {shortDate(days[i].ms, withYear)}
              </text>
            ))}

            {/* Area wash (~10%) to zero, then the 2px line. */}
            {area && <path d={area} fill={`url(#${gradientId})`} fillOpacity={0.1} />}
            {n > 1 && (
              <path
                d={line}
                fill="none"
                stroke={`url(#${gradientId})`}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Crosshair. */}
            {tip && (
              <line
                x1={tipX}
                x2={tipX}
                y1={PAD.top}
                y2={PAD.top + plotH}
                stroke={ZERO}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
            )}

            {/* End dot, or the hovered day's dot, with a surface ring. */}
            {(() => {
              const i = activeIdx ?? n - 1;
              const v = days[i].balance;
              return (
                <circle
                  cx={x(i)}
                  cy={y(v)}
                  r={4.5}
                  fill={colorAt(v)}
                  stroke={SURFACE}
                  strokeWidth={2}
                />
              );
            })()}

            {/* Hit layer: the whole plot, so the pointer only needs the X.
                pan-y keeps vertical page scrolling on touch screens. */}
            <rect
              x={left}
              y={0}
              width={plotW}
              height={PAD.top + plotH}
              fill="transparent"
              style={{ touchAction: "pan-y", cursor: "crosshair" }}
              onPointerDown={(e) => pick(e.clientX)}
              onPointerMove={(e) => pick(e.clientX)}
              onPointerLeave={(e) => {
                // A touch tap leaves at once: keep its readout until the next tap.
                if (e.pointerType === "mouse") setActive(null);
              }}
            />
          </svg>
        )}

        {ready && tip && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs shadow-lg"
            style={{
              left: Math.min(Math.max(tipX, 70), size.w - 70),
              top: tipY < size.h / 2 ? tipY + 12 : tipY - 52,
              transform: "translateX(-50%)",
            }}
          >
            <div className="font-semibold text-white">{formatPoints(tip.balance)} pts</div>
            <div className="text-slate-400">{fullDate(tip.ms)}</div>
          </div>
        )}
        <span className="sr-only" aria-live="polite">
          {tip ? `${fullDate(tip.ms)}: ${formatPoints(tip.balance)} points` : ""}
        </span>
      </div>

      {ready && n > 0 && (
        <details
          className="mt-2 text-xs text-slate-500"
          onToggle={(e) => setShowTable((e.target as HTMLDetailsElement).open)}
        >
          <summary className="cursor-pointer select-none hover:text-slate-300">
            Show as table
          </summary>
          {showTable && (
            <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-slate-800">
              <table className="w-full text-left">
                <thead className="sticky top-0 bg-slate-900 text-slate-400">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Day</th>
                    <th className="px-3 py-1.5 text-right font-medium">End-of-day balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-300">
                  {[...days].reverse().map((d) => (
                    <tr key={d.date}>
                      <td className="px-3 py-1">{fullDate(d.ms)}</td>
                      <td
                        className={`px-3 py-1 text-right tabular-nums ${
                          d.balance < 0 ? "text-rose-400" : ""
                        }`}
                      >
                        {formatPoints(d.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      )}
    </section>
  );
}
