"use client";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmt = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : String(v));
const money = (v: number) => `Rs ${Number(v).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
const monthLabel = (m: string) => { const [y, mo] = m.split("-"); return new Date(Number(y), Number(mo) - 1, 1).toLocaleString("en-GB", { month: "short" }) + " " + y.slice(2); };
export const CHART_COLORS = ["#243B80", "#6366F1", "#A5B4FC", "#15803D", "#B45309", "#64748B"];

type Series = { key: string; label: string; color?: string };

export function TrendChart({ data, series, type = "bar", height = 240, xKey = "month" }: { data: Record<string, string | number>[]; series: Series[]; type?: "bar" | "line"; height?: number; xKey?: string }) {
  // Draw the chart only in the browser: Recharts creates internal ids from a counter that differs between
  // the server and the browser, which caused an intermittent "hydration" error on the dashboard.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const rows = data.map((d) => ({ ...d, ...Object.fromEntries(series.map((s) => [s.key, Number(d[s.key] ?? 0)])) }));
  const allZero = rows.every((r) => series.every((s) => !Number(r[s.key])));
  if (!rows.length || allZero) return <div className="flex items-center justify-center text-sm text-muted" style={{ height }}>No activity in this period yet.</div>;
  if (!mounted) return <div style={{ height }} aria-hidden />;
  const common = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
      <XAxis dataKey={xKey} tickFormatter={xKey === "month" ? monthLabel : undefined} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
      <YAxis tickFormatter={fmt} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} width={44} />
      <Tooltip formatter={(v) => money(Number(v))} labelFormatter={(l) => (xKey === "month" ? monthLabel(String(l)) : String(l))} contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
      <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
    </>
  );
  return (
    <div style={{ height }} role="img" aria-label={`Chart of ${series.map((s) => s.label).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        {type === "bar" ? (
          <BarChart data={rows} barGap={2}>{common}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color ?? CHART_COLORS[i]} radius={[4, 4, 0, 0]} maxBarSize={28} />)}</BarChart>
        ) : (
          <LineChart data={rows}>{common}{series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color ?? CHART_COLORS[i]} strokeWidth={2} dot={{ r: 3 }} />)}</LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function RankBars({ items, valueLabel = "Amount" }: { items: { label: string; sub?: string; value: number; href?: string }[]; valueLabel?: string }) {
  if (!items.length) return <p className="py-8 text-center text-sm text-muted">Nothing to show yet.</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-2.5" aria-label={valueLabel}>
      {items.map((i) => (
        <li key={i.label + (i.sub ?? "")}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-medium">{i.href ? <a className="hover:text-primary hover:underline" href={i.href}>{i.label}</a> : i.label}{i.sub && <span className="ml-1 text-xs text-muted">{i.sub}</span>}</span>
            <span className="num shrink-0 text-xs font-semibold">{money(i.value)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
