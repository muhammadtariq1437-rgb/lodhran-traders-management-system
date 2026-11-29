import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging, likePattern } from "@/lib/paging";
import { Badge, EmptyState, Money, PageHeader, Pagination, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { D } from "@/lib/money";

export const metadata = { title: "Stock movements" };
const TYPES = ["opening", "purchase", "purchase_return", "sale", "sale_return", "adjustment_in", "adjustment_out", "damage", "expiry", "quarantine", "release", "disposal", "reversal", "reconciliation"];
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("inventory.view");
  const canCost = s.permissions.has("costs.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const { page, limit, offset } = paging(sp, 50);
  const q = sp.q?.trim() ?? "";
  const where = sql`m.organization_id=${s.organizationId} and m.date between ${p.from} and ${p.to} ${TYPES.includes(sp.type ?? "") ? sql`and m.type=${sp.type}` : sql``}
    ${q ? sql`and (p.name ilike ${likePattern(q)} or coalesce(b.batch_no,'') ilike ${likePattern(q)})` : sql``}`;
  const from = sql`from stock_movements m join product_variants v on v.id=m.variant_id join products p on p.id=v.product_id left join batches b on b.id=m.batch_id left join users u on u.id=m.created_by`;
  const rows = await db.execute<{ id: string; date: string; type: string; product: string; batch_id: string | null; batch_no: string | null; quantity: string; value: string | null; reason: string | null; user: string | null; cost_provisional: boolean }>(sql`
    select m.id, m.date, m.type, p.name || ' — ' || v.name product, m.batch_id, b.batch_no, m.quantity, m.value, m.reason, u.name "user", m.cost_provisional ${from} where ${where} order by m.date desc, m.created_at desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; inq: string; outq: string }>(sql`select count(*)::int n, coalesce(sum(case when m.quantity>0 then m.quantity end),0) inq, coalesce(sum(case when m.quantity<0 then m.quantity end),0) outq ${from} where ${where}`);
  return (
    <div>
      <PageHeader title="Stock movements" crumbs={[{ label: "Inventory" }, { label: "Movements" }]} description="Complete, traceable ledger of every quantity change." />
      <div className="card overflow-hidden">
        <FilterBar period placeholder="Medicine or batch…" exportHref="/api/export/movements" selects={[{ name: "type", label: "Type", options: TYPES.map((t) => ({ value: t, label: t.replace("_", " ") })) }]} />
        <div className="border-b border-line bg-slate-50/60 px-4 py-2 text-sm">{tot.n} movements · in +{Number(tot.inq)} · out {Number(tot.outq)}</div>
        {rows.length === 0 ? <EmptyState title="No movements in this period" /> : (
          <Table><thead><tr><th className="th">Date</th><th className="th">Type</th><th className="th">Medicine</th><th className="th">Batch</th><th className="th text-right">Qty</th>{canCost && <th className="th text-right">Value</th>}<th className="th">Reason</th><th className="th">By</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td className="td num">{formatDate(r.date)}</td><td className="td"><Badge tone={D(r.quantity).gt(0) ? "success" : D(r.quantity).lt(0) ? "danger" : "neutral"}>{r.type.replace("_", " ")}</Badge></td><td className="td">{r.product}</td><td className="td">{r.batch_id ? <Link className="link" href={`/inventory/batches/${r.batch_id}`}>{r.batch_no}</Link> : "—"}</td><td className="td num text-right">{Number(r.quantity)}</td>{canCost && <td className="td text-right">{r.value ? <Money value={r.value} /> : r.cost_provisional ? <Badge tone="warning">provisional</Badge> : "—"}</td>}<td className="td max-w-xs truncate">{r.reason}</td><td className="td">{r.user ?? "—"}</td></tr>)}</tbody></Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
