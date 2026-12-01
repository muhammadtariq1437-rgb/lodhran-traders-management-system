import Link from "next/link";
import { sql } from "drizzle-orm";
import { Undo2 } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging, likePattern } from "@/lib/paging";
import { EmptyState, Money, PageHeader, Pagination, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Purchase returns" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("purchases.view");
  const showAmt = false || s.permissions.has("costs.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "3m", sp.from, sp.to);
  const { page, limit, offset } = paging(sp);
  const q = sp.q?.trim() ?? "";
  const where = sql`r.organization_id=${s.organizationId} and r.date between ${p.from} and ${p.to} ${q ? sql`and (r.number ilike ${likePattern(q)} or pt.name ilike ${likePattern(q)} or d.number ilike ${likePattern(q)})` : sql``}`;
  const rows = await db.execute<{ id: string; number: string; date: string; party: string; party_id: string; doc: string; doc_id: string; reason: string; total: string; settlement: string; status: string }>(sql`
    select r.id, r.number, r.date, pt.name party, pt.id party_id, d.number doc, d.id doc_id, r.reason, r.total, r.settlement, r.status
    from purchase_returns r join suppliers pt on pt.id=r.supplier_id join purchases d on d.id=r.purchase_id where ${where} order by r.date desc, r.number desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; total: string }>(sql`select count(*)::int n, coalesce(sum(r.total),0) total from purchase_returns r join suppliers pt on pt.id=r.supplier_id join purchases d on d.id=r.purchase_id where ${where}`);
  return (
    <div>
      <PageHeader title="Purchase returns" crumbs={[{ href: "/purchases", label: "Purchases" }, { label: "Returns" }]} description="Returns are made from the original bill." />
      <div className="card overflow-hidden">
        <FilterBar period defaultPeriod="3m" placeholder="Return no., customer, bill…" />
        {showAmt && <div className="border-b border-line bg-slate-50/60 px-4 py-2 text-sm">{tot.n} returns · <Money value={tot.total} className="font-semibold" /></div>}
        {rows.length === 0 ? <EmptyState icon={<Undo2 className="size-5" />} title="No returns in this period" /> : (
          <Table>
            <thead><tr><th className="th">Return</th><th className="th">Date</th><th className="th">Customer / supplier</th><th className="th">Bill</th><th className="th">Reason</th><th className="th">How it was settled</th>{showAmt && <th className="th text-right">Amount</th>}<th className="th">Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50"><td className="td"><Link className="link" href={`/purchases/returns/${r.id}`}>{r.number}</Link></td><td className="td num">{formatDate(r.date)}</td>
                <td className="td"><Link href={`/suppliers/${r.party_id}`} className="hover:text-primary">{r.party}</Link></td><td className="td"><Link className="link" href={`/purchases/${r.doc_id}`}>{r.doc}</Link></td>
                <td className="td max-w-xs truncate">{r.reason}</td><td className="td">{r.settlement === "refund" ? "Refund" : "Balance adjusted"}</td>{showAmt && <td className="td text-right"><Money value={r.total} /></td>}<td className="td"><StatusBadge status={r.status} /></td></tr>))}</tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
