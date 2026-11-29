import Link from "next/link";
import { sql } from "drizzle-orm";
import { Boxes, SlidersHorizontal } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { formatDate, todayPK, addDays } from "@/lib/dates";
import { paging, likePattern, isUuid } from "@/lib/paging";
import { Badge, ButtonLink, EmptyState, Money, PageHeader, Pagination, Qty, Stat, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Stock & batches" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("inventory.view");
  const canCost = s.permissions.has("costs.view");
  const sp = await searchParams;
  const { page, limit, offset } = paging(sp, 40);
  const today = todayPK();
  const q = sp.q?.trim() ?? "";
  const st = sp.state ?? "in_stock";
  const stateCond = {
    in_stock: sql`and b.available_qty <> 0 and b.status in ('active','quarantined')`,
    sellable: sql`and b.available_qty > 0 and b.status='active' and (b.expiry_date is null or b.expiry_date >= ${today})`,
    expiring: sql`and b.available_qty > 0 and b.status='active' and b.expiry_date between ${today} and ${addDays(today, 90)}`,
    expired: sql`and b.available_qty > 0 and b.expiry_date < ${today} and b.status in ('active','quarantined')`,
    quarantined: sql`and b.status='quarantined' and b.available_qty <> 0`,
    negative: sql`and b.available_qty < 0`,
    all: sql``,
  }[st] ?? sql``;
  const where = sql`b.organization_id=${s.organizationId} ${stateCond} ${isUuid(sp.variant) ? sql`and b.variant_id=${sp.variant}` : sql``}
    ${q ? sql`and (b.batch_no ilike ${likePattern(q)} or p.name ilike ${likePattern(q)} or v.sku ilike ${likePattern(q)})` : sql``}`;
  const from = sql`from batches b join product_variants v on v.id=b.variant_id join products p on p.id=v.product_id join units u on u.id=v.base_unit_id left join suppliers sp on sp.id=b.supplier_id`;
  const rows = await db.execute<{ id: string; batch_no: string; product: string; product_id: string; variant: string; unit: string; supplier: string | null; expiry_date: string | null; available_qty: string; unit_cost: string | null; sale_rate: string | null; status: string; location: string | null }>(sql`
    select b.id, b.batch_no, p.name product, p.id product_id, v.name variant, u.name unit, sp.name supplier, b.expiry_date, b.available_qty, b.unit_cost, coalesce(b.sale_rate, v.default_sale_rate) sale_rate, b.status, b.location
    ${from} where ${where} order by b.expiry_date nulls last, p.name limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; qty: string; cost: string; sale: string; expired_cost: string; quarantined_cost: string; negative: number; provisional: number }>(sql`
    select count(*)::int n, coalesce(sum(b.available_qty),0) qty,
      coalesce(sum(case when b.available_qty>0 then b.available_qty*coalesce(b.unit_cost,0) end),0) cost,
      coalesce(sum(case when b.available_qty>0 and b.status='active' and (b.expiry_date is null or b.expiry_date>=${today}) then b.available_qty*coalesce(b.sale_rate, v.default_sale_rate,0) end),0) sale,
      coalesce(sum(case when b.available_qty>0 and b.expiry_date<${today} then b.available_qty*coalesce(b.unit_cost,0) end),0) expired_cost,
      coalesce(sum(case when b.available_qty>0 and b.status='quarantined' then b.available_qty*coalesce(b.unit_cost,0) end),0) quarantined_cost,
      count(*) filter (where b.available_qty<0)::int negative, count(*) filter (where b.unit_cost is null and b.available_qty<>0)::int provisional
    ${from} where ${where}`);
  return (
    <div className="space-y-4">
      <PageHeader title="Stock & batches" crumbs={[{ label: "Inventory" }, { label: "Stock" }]} description="Every quantity is traceable to stock movements. Sales always use manually selected batches."
        actions={s.permissions.has("inventory.adjust") && <ButtonLink href="/inventory/adjustments/new" variant="secondary"><SlidersHorizontal className="size-4" />Adjust stock</ButtonLink>} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Batches (filtered)" value={tot.n} sub={`${Number(tot.qty)} base units`} />
        <Stat label="Potential sale value" value={<Money value={tot.sale} />} sub="Sellable, unexpired stock" />
        {canCost && <><Stat label="Stock at cost" value={<Money value={tot.cost} />} sub={tot.provisional ? `${tot.provisional} batch(es) with unknown cost` : "Actual batch costs"} />
          <Stat label="Expired at cost" value={<Money value={tot.expired_cost} />} tone="danger" /><Stat label="Quarantined at cost" value={<Money value={tot.quarantined_cost} />} tone="warning" /></>}
      </div>
      <div className="card overflow-hidden">
        <FilterBar placeholder="Batch, medicine, SKU…" exportHref="/api/export/stock" pdfHref="/api/pdf/report/stock"
          selects={[{ name: "state", label: "Show", options: [{ value: "in_stock", label: "In stock (default)" }, { value: "sellable", label: "Sellable" }, { value: "expiring", label: "Expiring ≤ 90 days" }, { value: "expired", label: "Expired" }, { value: "quarantined", label: "Quarantined" }, { value: "negative", label: "Negative (exceptions)" }, { value: "all", label: "All incl. empty" }] }]} />
        {rows.length === 0 ? <EmptyState icon={<Boxes className="size-5" />} title="No batches match" description="Stock enters through purchases or opening stock on a medicine's page." /> : (
          <Table>
            <thead><tr><th className="th">Batch</th><th className="th">Medicine</th><th className="th">Supplier</th><th className="th">Expiry</th><th className="th text-right">Available</th>{canCost && <th className="th text-right">Unit cost</th>}<th className="th text-right">Sale rate</th>{canCost && <th className="th text-right">Value at cost</th>}<th className="th">Status</th></tr></thead>
            <tbody>{rows.map((r) => {
              const expired = r.expiry_date && r.expiry_date < today;
              const days = r.expiry_date ? Math.round((Date.parse(r.expiry_date) - Date.parse(today)) / 864e5) : null;
              return (
                <tr key={r.id} className={`hover:bg-slate-50 ${Number(r.available_qty) < 0 ? "bg-danger-bg/40" : ""}`}>
                  <td className="td"><Link className="link" href={`/inventory/batches/${r.id}`}>{r.batch_no}</Link></td>
                  <td className="td"><Link className="hover:text-primary" href={`/products/${r.product_id}`}>{r.product}</Link> <span className="text-muted">{r.variant}</span></td>
                  <td className="td">{r.supplier ?? "—"}</td>
                  <td className="td num whitespace-nowrap">{r.expiry_date ? formatDate(r.expiry_date) : "—"} {expired ? <Badge tone="danger">expired</Badge> : days !== null && days <= 90 ? <Badge tone="warning">{days}d</Badge> : null}</td>
                  <td className="td text-right font-semibold"><Qty value={r.available_qty} unit={r.unit} /></td>
                  {canCost && <td className="td text-right">{r.unit_cost ? <Money value={r.unit_cost} /> : <Badge tone="warning">provisional</Badge>}</td>}
                  <td className="td text-right">{r.sale_rate ? <Money value={r.sale_rate} /> : "—"}</td>
                  {canCost && <td className="td text-right"><Money value={Number(r.available_qty) * Number(r.unit_cost ?? 0)} /></td>}
                  <td className="td"><StatusBadge status={expired && r.status === "active" ? "expired" : r.status} /></td>
                </tr>);
            })}</tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
