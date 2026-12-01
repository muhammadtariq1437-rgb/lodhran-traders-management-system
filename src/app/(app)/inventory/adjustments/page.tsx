import { say } from "@/lib/words";
import { sql } from "drizzle-orm";
import { SlidersHorizontal } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging } from "@/lib/paging";
import { ButtonLink, EmptyState, Money, PageHeader, Pagination, Qty, Table, Badge } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Stock corrections" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("inventory.view");
  const canCost = s.permissions.has("costs.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "3m", sp.from, sp.to);
  const { page, limit, offset } = paging(sp);
  const where = sql`a.organization_id=${s.organizationId} and a.date between ${p.from} and ${p.to} ${sp.type ? sql`and a.type=${sp.type}` : sql``}`;
  const rows = await db.execute<{ id: string; number: string; date: string; type: string; reason: string; total_value: string; user: string | null; product: string; batch_no: string | null; quantity: string }>(sql`
    select a.id, a.number, a.date, a.type, a.reason, a.total_value, u.name "user", p.name || ' — ' || v.name product, b.batch_no, l.quantity
    from stock_adjustments a join stock_adjustment_lines l on l.adjustment_id=a.id join product_variants v on v.id=l.variant_id join products p on p.id=v.product_id left join batches b on b.id=l.batch_id left join users u on u.id=a.created_by
    where ${where} order by a.date desc, a.number desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number }>(sql`select count(*)::int n from stock_adjustments a join stock_adjustment_lines l on l.adjustment_id=a.id where ${where}`);
  return (
    <div>
      <PageHeader title="Stock corrections" crumbs={[{ label: "Stock" }, { label: "Stock corrections" }]} actions={s.permissions.has("inventory.adjust") && <ButtonLink href="/inventory/adjustments/new"><SlidersHorizontal className="size-4" />New stock correction</ButtonLink>} />
      <div className="card overflow-hidden">
        <FilterBar search={false} period defaultPeriod="3m" selects={[{ name: "type", label: "Type", options: ["increase", "decrease", "damage", "expiry", "quarantine", "release", "disposal"].map((t) => ({ value: t, label: say(t) })) }]} />
        {rows.length === 0 ? <EmptyState title="No stock corrections in this period" /> : (
          <Table><thead><tr><th className="th">Number</th><th className="th">Date</th><th className="th">Type</th><th className="th">Medicine / batch</th><th className="th text-right">Qty</th>{canCost && <th className="th text-right">Value</th>}<th className="th">Reason</th><th className="th">By</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={r.id + i}><td className="td">{r.number}</td><td className="td num">{formatDate(r.date)}</td><td className="td"><Badge tone={["increase", "release"].includes(r.type) ? "success" : r.type === "quarantine" ? "warning" : "danger"}>{say(r.type)}</Badge></td><td className="td">{r.product} <span className="text-muted">{r.batch_no}</span></td><td className="td text-right"><Qty value={r.quantity} /></td>{canCost && <td className="td text-right"><Money value={r.total_value} /></td>}<td className="td max-w-xs truncate">{r.reason}</td><td className="td">{r.user ?? "—"}</td></tr>)}</tbody></Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
