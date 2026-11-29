import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth";
import { canRun, findReport } from "@/server/reports/registry";
import { getDataset } from "@/server/reports/datasets";
import { PageHeader, Alert } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { ReportTable } from "@/components/report-table";
import { AsOfInput } from "./as-of";

export default async function Page({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("reports.view");
  const { key } = await params;
  const rep = findReport(key);
  if (!rep) notFound();
  if (!canRun(s, rep)) return <Alert tone="danger" title="Restricted">This report requires permissions your role does not have.</Alert>;
  const sp = await searchParams;
  const { result, subtitle } = await getDataset(s, key, sp as Record<string, string | undefined>);
  const canExport = s.permissions.has("data.export");
  return (
    <div>
      <PageHeader title={rep.title} crumbs={[{ href: "/reports", label: "Reports" }, { label: rep.group }]} description={`${rep.description} · ${subtitle}`} />
      <div className="card overflow-hidden">
        <FilterBar search={["sales-by-customer", "sales-by-product"].includes(key)} period={rep.period} exportHref={canExport ? `/api/export/${key}` : undefined} pdfHref={`/api/pdf/report/${key}`}>
          {!rep.period && <AsOfInput />}
        </FilterBar>
        <ReportTable result={result} />
        {result.notes && result.notes.length > 0 && <div className="space-y-1 border-t border-line px-4 py-3 text-xs text-muted">{result.notes.map((n, i) => <p key={i}>{n}</p>)}</div>}
      </div>
    </div>
  );
}
