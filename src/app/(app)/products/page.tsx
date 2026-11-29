import Link from "next/link";
import { sql } from "drizzle-orm";
import { Pill, Plus } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { paging, likePattern } from "@/lib/paging";
import { todayPK } from "@/lib/dates";
import { Badge, ButtonLink, EmptyState, Money, PageHeader, Pagination, Qty, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Medicines" };

export default async function Products({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("products.view");
  const sp = await searchParams;
  const { page, limit, offset } = paging(sp, 40);
  const q = sp.q?.trim() ?? "";
  const today = todayPK();
  const where = sql`p.organization_id=${s.organizationId}
    ${q ? sql`and (p.name ilike ${likePattern(q)} or p.code ilike ${likePattern(q)} or exists (select 1 from product_variants v where v.product_id=p.id and (v.sku ilike ${likePattern(q)} or v.barcode = ${q})))` : sql``}
    ${sp.config === "needs" ? sql`and p.requires_configuration` : sp.config === "ready" ? sql`and not p.requires_configuration` : sql``}
    ${sp.status === "inactive" ? sql`and p.status='inactive'` : sp.status === "active" ? sql`and p.status='active'` : sql``}`;
  const rows = await db.execute<{ id: string; code: string; name: string; category: string | null; manufacturer: string | null; status: string; requires_configuration: boolean; is_demo: boolean; variants: number; stock: string; sale_from: string | null; sale_to: string | null }>(sql`
    select p.id, p.code, p.name, c.name category, mf.name manufacturer, p.status, p.requires_configuration, p.is_demo,
      (select count(*)::int from product_variants v where v.product_id=p.id) variants,
      coalesce((select sum(b.available_qty) from batches b join product_variants v on v.id=b.variant_id where v.product_id=p.id and b.status='active' and (b.expiry_date is null or b.expiry_date>=${today})),0) stock,
      (select min(default_sale_rate) from product_variants v where v.product_id=p.id) sale_from, (select max(default_sale_rate) from product_variants v where v.product_id=p.id) sale_to
    from products p left join categories c on c.id=p.category_id left join manufacturers mf on mf.id=p.manufacturer_id
    where ${where} order by p.is_demo, p.name limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; needs: number }>(sql`select count(*)::int n, count(*) filter (where p.requires_configuration)::int needs from products p where ${where}`);
  return (
    <div>
      <PageHeader title="Medicines" crumbs={[{ label: "Inventory" }, { label: "Medicines" }]} description={`${tot.n} medicines · ${tot.needs} still require configuration (packaging, units and prices are never invented)`}
        actions={s.permissions.has("products.manage") && <ButtonLink href="/products/new"><Plus className="size-4" />New medicine</ButtonLink>} />
      <div className="card overflow-hidden">
        <FilterBar placeholder="Name, code, SKU or barcode…" exportHref="/api/export/products"
          selects={[{ name: "config", label: "Configuration", options: [{ value: "needs", label: "Requires configuration" }, { value: "ready", label: "Configured" }] }, { name: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] }]} />
        {rows.length === 0 ? <EmptyState icon={<Pill className="size-5" />} title="No medicines found" /> : (
          <Table>
            <thead><tr><th className="th">Code</th><th className="th">Name</th><th className="th">Category</th><th className="th">Manufacturer</th><th className="th text-right">Variants</th><th className="th text-right">Sale rate</th><th className="th text-right">Sellable stock</th><th className="th">Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="td num text-muted">{r.code}</td>
                  <td className="td"><Link href={`/products/${r.id}`} className="link">{r.name}</Link>{r.is_demo && <Badge className="ml-1.5">demo</Badge>}</td>
                  <td className="td">{r.category ?? "—"}</td><td className="td">{r.manufacturer ?? "—"}</td>
                  <td className="td num text-right">{r.variants}</td>
                  <td className="td text-right">{r.sale_from ? (r.sale_from === r.sale_to ? <Money value={r.sale_from} /> : <><Money value={r.sale_from} /> – <Money value={r.sale_to} /></>) : "—"}</td>
                  <td className="td text-right"><Qty value={r.stock} /></td>
                  <td className="td">{r.requires_configuration ? <Badge tone="warning">Requires configuration</Badge> : <StatusBadge status={r.status} />}</td>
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
