import Link from "next/link";
import { BarChart3, Lock } from "lucide-react";
import { requireUser } from "@/server/auth";
import { REPORTS, canRun } from "@/server/reports/registry";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Reports" };
export default async function Page() {
  const s = await requireUser("reports.view");
  const groups = [...new Set(REPORTS.map((r) => r.group))];
  return (
    <div className="space-y-5">
      <PageHeader title="Reports" crumbs={[{ label: "Reports" }]} description="Every report supports filters, full filtered totals, print/PDF and Excel export. Party statements are on each customer/supplier page; cash books on each account." />
      {groups.map((g) => (
        <section key={g}>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{g}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {REPORTS.filter((r) => r.group === g).map((r) => {
              const ok = canRun(s, r);
              return ok ? (
                <Link key={r.key} href={`/reports/${r.key}`} className="card flex gap-3 p-4 transition hover:border-soft"><BarChart3 className="mt-0.5 size-5 text-accent" /><span><span className="block text-sm font-semibold">{r.title}</span><span className="block text-xs text-muted">{r.description}</span></span></Link>
              ) : (
                <div key={r.key} className="card flex gap-3 p-4 opacity-60"><Lock className="mt-0.5 size-5 text-muted" /><span><span className="block text-sm font-semibold">{r.title}</span><span className="block text-xs text-muted">Restricted for your role</span></span></div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
