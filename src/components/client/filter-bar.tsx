"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Search, Loader2, Download, FileText } from "lucide-react";
import { PERIODS } from "@/lib/dates";

type SelectDef = { name: string; label: string; options: { value: string; label: string }[] };

/** URL-driven filters: search (debounced), period/custom dates, and selects. Pages read them server-side. */
export function FilterBar({ search = true, period = false, selects = [], placeholder = "Search…", exportHref, pdfHref, children, defaultPeriod = "month" }: {
  defaultPeriod?: string; search?: boolean; period?: boolean; selects?: SelectDef[]; placeholder?: string; exportHref?: string; pdfHref?: string; children?: ReactNode;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    next.delete("page");
    start(() => router.replace(`${path}?${next.toString()}`));
  }

  useEffect(() => {
    if (!search) return;
    if ((params.get("q") ?? "") === q) return;
    const t = setTimeout(() => update({ q: q.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const periodKey = params.get("period") ?? defaultPeriod;
  const qs = params.toString();
  return (
    <div className="no-print flex flex-wrap items-end gap-2 border-b border-line p-3">
      {search && (
        <div className="relative min-w-[200px] flex-1">
          <label className="sr-only" htmlFor="filter-q">Search</label>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input id="filter-q" className="input pl-8" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      {period && (
        <>
          <div>
            <label className="label" htmlFor="filter-period">Period</label>
            <select id="filter-period" className="input w-40" value={periodKey} onChange={(e) => update({ period: e.target.value, ...(e.target.value !== "custom" ? { from: null, to: null } : {}) })}>
              {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
          {periodKey === "custom" && (
            <>
              <div><label className="label" htmlFor="filter-from">From</label><input id="filter-from" type="date" className="input w-40" defaultValue={params.get("from") ?? ""} onChange={(e) => update({ from: e.target.value })} /></div>
              <div><label className="label" htmlFor="filter-to">To</label><input id="filter-to" type="date" className="input w-40" defaultValue={params.get("to") ?? ""} onChange={(e) => update({ to: e.target.value })} /></div>
            </>
          )}
        </>
      )}
      {selects.map((s) => (
        <div key={s.name}>
          <label className="label" htmlFor={`filter-${s.name}`}>{s.label}</label>
          <select id={`filter-${s.name}`} className="input w-40" value={params.get(s.name) ?? ""} onChange={(e) => update({ [s.name]: e.target.value || null })}>
            <option value="">All</option>
            {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      ))}
      {children}
      <div className="ml-auto flex items-center gap-2">
        {pending && <Loader2 className="size-4 animate-spin text-muted" aria-label="Loading" />}
        {pdfHref && <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`${pdfHref}${pdfHref.includes("?") ? "&" : "?"}${qs}`} target="_blank" rel="noopener"><FileText className="size-4" />PDF</a>}
        {exportHref && <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}${qs}`}><Download className="size-4" />Excel</a>}
      </div>
    </div>
  );
}
