import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { Pill } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { paging, likePattern } from "@/lib/paging";
import { todayPK } from "@/lib/dates";
import { Alert, Badge, EmptyState, Money, PageHeader, Pagination, Qty, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { QuickMedicine } from "./quick-medicine";

export const metadata = { title: "Medicines & rates" };

export default async function Products({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("products.view");
  const sp = await searchParams;
  const { page, limit, offset } = paging(sp, 50);
  const q = sp.q?.trim() ?? "";
  const today = todayPK();
  const manage = s.permissions.has("products.manage");
  const canStock = s.permissions.has("inventory.adjust");
  const canCost = s.permissions.has("costs.view");
  const units = (await db.select().from(schema.units).where(eq(schema.units.organizationId, s.organizationId))).map((u) => ({ id: u.id, name: u.name, code: u.code }));
  const where = sql`p.organization_id=${s.organizationId} and p.status='active'
    ${q ? sql`and (p.name ilike ${likePattern(q)} or coalesce(v.sku,'') ilike ${likePattern(q)} or coalesce(v.barcode,'') = ${q})` : sql``}
    ${sp.config === "needs" ? sql`and v.id is null` : sp.config === "ready" ? sql`and v.id is not null` : sql``}`;
  // One row per sellable packing (variant); medicines with no rate yet appear once with a "Set rate" button.
  const rows = await db.execute<{ product_id: string; name: string; variant_id: string | null; packing: string | null; unit: string | null; unit_id: string | null; sale_rate: string | null; purchase_rate: string | null; stock: string; is_demo: boolean }>(sql`
    select p.id product_id, p.name, v.id variant_id, v.name packing, u.name unit, u.id unit_id, v.default_sale_rate sale_rate, v.default_purchase_rate purchase_rate, p.is_demo,
      coalesce((select sum(b.available_qty) from batches b where b.variant_id=v.id and b.status='active' and (b.expiry_date is null or b.expiry_date>=${today})),0) stock
    from products p left join product_variants v on v.product_id=p.id and v.status='active' left join units u on u.id=v.base_unit_id
    where ${where} order by (v.default_sale_rate is null), p.is_demo, p.name, v.name limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; needs: number }>(sql`select count(*)::int n, count(*) filter (where v.id is null)::int needs
    from products p left join product_variants v on v.product_id=p.id and v.status='active' where ${where}`);
  return (
    <div>
      <PageHeader title="Medicines & rates" crumbs={[{ label: "Medicines" }]} description="Every medicine with its sale rate and stock. Tap “Set rate” to make a medicine ready for billing."
        actions={manage && <QuickMedicine units={units} label="Add medicine" size="lg" canStock={canStock} startOpen={sp.add === "1"} />} />
      {tot.needs > 0 && <div className="mb-3"><Alert tone="warning" title={`${tot.needs} medicine(s) have no rate yet`}>These come from your medicine list. Press <strong>Set rate</strong> next to each one before making bills for it.</Alert></div>}
      <div className="card overflow-hidden">
        <FilterBar placeholder="Search medicine name…" pdfHref="/api/pdf/report/products"
          selects={[{ name: "config", label: "Show", options: [{ value: "needs", label: "No rate yet" }, { value: "ready", label: "Ready to sell" }] }]} />
        {rows.length === 0 ? <EmptyState icon={<Pill className="size-5" />} title="No medicines found" action={manage && <QuickMedicine units={units} label="Add medicine" canStock={canStock} />} /> : (
          <Table>
            <thead><tr><th className="th">Medicine</th><th className="th">Packing</th><th className="th text-right">Sale rate</th>{canCost && <th className="th text-right">Purchase rate</th>}<th className="th text-right">In stock</th><th className="th text-right">Action</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.product_id + (r.variant_id ?? "")} className="hover:bg-slate-50">
                  <td className="td"><Link href={`/products/${r.product_id}`} className="text-[15px] font-semibold text-ink hover:text-primary">{r.name}</Link>{r.is_demo && <Badge className="ml-1.5">demo</Badge>}</td>
                  <td className="td text-muted">{r.variant_id ? `${r.packing}${r.unit && r.packing !== r.unit ? ` · per ${r.unit.toLowerCase()}` : ""}` : "—"}</td>
                  <td className="td text-right text-[15px] font-bold">{r.sale_rate ? <Money value={r.sale_rate} /> : <Badge tone="warning">no rate</Badge>}</td>
                  {canCost && <td className="td text-right">{r.purchase_rate ? <Money value={r.purchase_rate} /> : "—"}</td>}
                  <td className="td text-right">{r.variant_id ? <Qty value={r.stock} unit={r.unit?.toLowerCase()} /> : "—"}</td>
                  <td className="td text-right">
                    {manage && (r.variant_id
                      ? <QuickMedicine units={units} label="Change rate" variant="secondary" size="sm" canStock={canStock} preset={{ productId: r.product_id, name: r.name, unitId: r.unit_id ?? undefined, packing: r.packing ?? undefined, saleRate: r.sale_rate ? String(Number(r.sale_rate)) : "", purchaseRate: r.purchase_rate ? String(Number(r.purchase_rate)) : "" }} />
                      : <QuickMedicine units={units} label="Set rate" variant="accent" size="sm" canStock={canStock} preset={{ productId: r.product_id, name: r.name }} />)}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
