import Link from "next/link";
import { say } from "@/lib/words";
const CODE_KEYS = new Set(["status", "type", "sale_type", "payment_type", "kind", "method", "settlement", "disposition", "account_type"]);
import type { ReportResult } from "@/server/reports/registry";
import { formatDate } from "@/lib/dates";
import { Money, Qty, Table, EmptyState } from "@/components/ui";

export function ReportTable({ result }: { result: ReportResult }) {
  if (result.rows.length === 0) return <EmptyState title="No data for these filters" />;
  const right = (t?: string) => t === "money" || t === "qty" || t === "pct";
  return (
    <Table>
      <thead><tr>{result.columns.map((c) => <th key={c.key} className={`th ${right(c.type) ? "text-right" : ""}`}>{c.label}</th>)}</tr></thead>
      <tbody>
        {result.rows.map((r, i) => (
          <tr key={i} className="hover:bg-slate-50">
            {result.columns.map((c) => {
              const v = CODE_KEYS.has(c.key) && typeof r[c.key] === "string" ? say(String(r[c.key])) : r[c.key];
              const content = v === null || v === undefined || v === "" ? "" : c.type === "money" ? <Money value={String(v)} /> : c.type === "qty" ? <Qty value={String(v)} /> : c.type === "date" ? formatDate(String(v)) : c.type === "pct" ? `${v}%` : c.type === "link" && c.hrefKey && r[c.hrefKey] ? <Link className="link" href={String(r[c.hrefKey])}>{String(v)}</Link> : String(v);
              return <td key={c.key} className={`td ${right(c.type) ? "text-right" : ""} ${c.type === "date" ? "num whitespace-nowrap" : ""}`}>{content}</td>;
            })}
          </tr>
        ))}
      </tbody>
      {result.totals && (
        <tfoot><tr className="bg-slate-50 font-bold">{result.columns.map((c, i) => <td key={c.key} className={`td ${right(c.type) ? "text-right" : ""}`}>{result.totals![c.key] !== undefined ? <Money value={result.totals![c.key]} /> : i === 0 ? "Total (all rows)" : ""}</td>)}</tr></tfoot>
      )}
    </Table>
  );
}
