import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import clsx from "clsx";
import type { ComponentProps, ReactNode } from "react";
import { formatMoney, formatQty, type Num } from "@/lib/money";

export const cn = clsx;

type Variant = "primary" | "secondary" | "ghost" | "danger" | "accent";
const variants: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover shadow-sm",
  accent: "bg-accent text-white hover:bg-indigo-600 shadow-sm",
  secondary: "bg-white text-ink border border-line hover:bg-slate-50",
  ghost: "text-slate-600 hover:bg-slate-100",
  danger: "bg-danger text-white hover:bg-red-800",
};
const base = "inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";
const sizes = { sm: "h-8 px-2.5 text-xs", md: "h-9 px-3.5 text-sm", lg: "h-11 px-5 text-sm" };

export function Button({ variant = "primary", size = "md", className, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <button className={cn(base, variants[variant], sizes[size], className)} {...p} />;
}
export function ButtonLink({ variant = "primary", size = "md", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <Link className={cn(base, variants[variant], sizes[size], className)} {...p} />;
}

export function Card({ className, title, actions, children, padded = true }: { className?: string; title?: ReactNode; actions?: ReactNode; children: ReactNode; padded?: boolean }) {
  return (
    <section className={cn("card min-w-0", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions, crumbs }: { title: string; description?: ReactNode; actions?: ReactNode; crumbs?: { href?: string; label: string }[] }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-xs text-muted">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden>/</span>}
                {c.href ? <Link href={c.href} className="hover:text-primary">{c.label}</Link> : <span className="text-slate-500">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="truncate text-xl font-bold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const tones = {
  neutral: "bg-slate-100 text-slate-700",
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  info: "bg-info-bg text-primary",
};
export type Tone = keyof typeof tones;
export function Badge({ tone = "neutral", children, className, icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", tones[tone], className)}>{icon}{children}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, Tone> = { posted: "success", active: "success", open: "warning", voided: "danger", corrected: "warning", inactive: "neutral", quarantined: "warning", disposed: "neutral", reconciled: "success", draft: "info", expired: "danger", returned: "neutral" };
  return <Badge tone={map[status] ?? "neutral"}>{say(status)}</Badge>;
}

export function Money({ value, className, colored = false, currency = true }: { value: Num; className?: string; colored?: boolean; currency?: boolean }) {
  const n = Number(value ?? 0);
  return <span className={cn("num whitespace-nowrap", colored && (n < 0 ? "text-danger" : n > 0 ? "text-ink" : "text-muted"), className)}>{formatMoney(value, { currency })}</span>;
}
export function Qty({ value, unit, className }: { value: Num; unit?: string; className?: string }) {
  return <span className={cn("num whitespace-nowrap", className)}>{formatQty(value)}{unit ? ` ${unit}` : ""}</span>;
}

export function Field({ label, htmlFor, error, hint, children, className, required }: { label: string; htmlFor?: string; error?: string; hint?: ReactNode; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">{label}{required && <span className="text-danger"> *</span>}</label>
      {children}
      {error ? <p className="mt-1 text-xs text-danger" role="alert">{error}</p> : hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Input(p: ComponentProps<"input">) { return <input {...p} className={cn("input", p.className)} />; }
export function Textarea(p: ComponentProps<"textarea">) { return <textarea rows={3} {...p} className={cn("input", p.className)} />; }
export function Select({ children, ...p }: ComponentProps<"select">) { return <select {...p} className={cn("input pr-8", p.className)}>{children}</select>; }

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      {icon && <div className="mb-1 rounded-full bg-info-bg p-3 text-primary">{icon}</div>}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-x-auto", className)}><table className="w-full border-collapse">{children}</table></div>;
}

export function Stat({ label, value, sub, tone, icon, href }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone; icon?: ReactNode; href?: string }) {
  const body = (
    <div className="card h-full p-4 transition hover:border-soft">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
        {icon && <span className={cn("rounded-lg p-1.5", tone ? tones[tone] : "bg-info-bg text-primary")}>{icon}</span>}
      </div>
      <p className="num mt-2 text-xl font-bold tracking-tight text-ink">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

export function Alert({ tone = "info", title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2 text-sm", tone === "danger" ? "border-red-200 bg-danger-bg text-red-900" : tone === "warning" ? "border-amber-200 bg-warning-bg text-amber-900" : tone === "success" ? "border-green-200 bg-success-bg text-green-900" : "border-indigo-200 bg-info-bg text-indigo-950")} role={tone === "danger" ? "alert" : "status"}>
      {title && <p className="font-semibold">{title}</p>}
      {children}
    </div>
  );
}

export function Pagination({ page, pageSize, total, baseParams }: { page: number; pageSize: number; total: number; baseParams: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => "?" + new URLSearchParams({ ...Object.fromEntries(Object.entries(baseParams).filter(([, v]) => v)), page: String(p) } as Record<string, string>).toString();
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-xs text-muted">
      <span className="num">{total === 0 ? "No records" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}</span>
      <div className="flex gap-1">
        {page > 1 ? <Link className="rounded-md border border-line px-2.5 py-1 hover:bg-slate-50" href={href(page - 1)}>Previous</Link> : <span className="rounded-md border border-line px-2.5 py-1 opacity-40">Previous</span>}
        <span className="num px-2 py-1">Page {page} / {pages}</span>
        {page < pages ? <Link className="rounded-md border border-line px-2.5 py-1 hover:bg-slate-50" href={href(page + 1)}>Next</Link> : <span className="rounded-md border border-line px-2.5 py-1 opacity-40">Next</span>}
      </div>
    </div>
  );
}

export function DL({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 border-b border-dashed border-line py-1">
          <dt className="text-muted">{k}</dt><dd className="text-right font-medium text-ink">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
