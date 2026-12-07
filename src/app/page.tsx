import { getActivity, getBalanceHistory, getStats } from "@/lib/queries";
import { formatPoints } from "@/lib/points";
import DashboardRefresh from "./DashboardRefresh";
import { EarningRow, HistoryRow } from "./ActivityRows";
import ActivityView from "./ActivityView";
import BalanceCard from "./BalanceCard";
import BalanceChart from "./BalanceChart";

export const dynamic = "force-dynamic";

// A negative value (net earned can dip below zero) turns rose with a "−".
function StatCard({ label, value, accent }: { label: string; value: number; accent: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="text-sm text-slate-400">{label}</div>
      <div className={`mt-1 text-3xl font-bold ${value < 0 ? "text-rose-400" : accent}`}>
        {formatPoints(value)}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const stats = getStats();
  const activity = getActivity();
  return (
    <div className="space-y-8">
      <DashboardRefresh />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <BalanceCard balance={stats.balance} />
        <StatCard label="Net earned" value={stats.netEarned} accent="text-sky-400" />
        <StatCard label="Total spent" value={stats.totalSpent} accent="text-rose-400" />
      </div>

      <BalanceChart points={getBalanceHistory()} />

      <ActivityView
        earnings={
          stats.recentEarnings.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nothing yet. Complete tasks in Todoist — they show up in Review,
              where you assign their points.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800">
              {stats.recentEarnings.map((e) => (
                <EarningRow key={e.id} e={e} />
              ))}
            </ul>
          )
        }
        history={
          stats.history.length === 0 ? (
            <p className="text-sm text-slate-500">No redemptions or adjustments yet.</p>
          ) : (
            <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800">
              {stats.history.map((e) => (
                <HistoryRow key={`${e.kind}-${e.id}`} e={e} />
              ))}
            </ul>
          )
        }
        combined={
          activity.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nothing yet. Earnings, losses, redemptions and balance
              adjustments all show up here.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800">
              {activity.map((a) =>
                a.kind === "earn" ? (
                  <EarningRow key={`earn-${a.earning.id}`} e={a.earning} showKind />
                ) : (
                  <HistoryRow key={`${a.history.kind}-${a.history.id}`} e={a.history} showKind />
                )
              )}
            </ul>
          )
        }
      />
    </div>
  );
}
