import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import { sql } from "drizzle-orm";
import { Receipt, ShoppingCart } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging, likePattern, isUuid } from "@/lib/paging";
import { Badge, ButtonLink, EmptyState, Money, PageHeader, Pagination, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Bills" };

export default async function SalesList({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("sales.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const { page, limit, offset } = paging(sp);
  const q = sp.q?.trim() ?? "";
  const status = ["posted", "voided", "corrected"].includes(sp.status ?? "") ? sp.status! : null;
  const type = ["cash", "credit", "partial"].includes(sp.type ?? "") ? sp.type! : null;
  const where = sql`s.organization_id=${s.organizationId} and s.date between ${p.from} and ${p.to}
    ${q ? sql`and (s.number ilike ${likePattern(q)} or c.name ilike ${likePattern(q)} or c.code ilike ${likePattern(q)})` : sql``}
    ${status ? sql`and s.status=${status}` : sql``} ${type ? sql`and s.sale_type=${type}` : sql``}
    ${isUuid(sp.customer) ? sql`and s.customer_id=${sp.customer}` : sql``}`;
  const rows = await db.execute<{ id: string; number: string; date: string; customer: string; customer_id: string; sale_type: string; total: string; paid: string; status: string; has_provisional_cost: boolean; has_stock_override: boolean; outstanding: string }>(sql`
    select s.id, s.number, s.date, c.name customer, c.id customer_id, s.sale_type, s.total, s.paid, s.status, s.has_provisional_cost, s.has_stock_override,
      case when s.status='posted' then s.total - coalesce((select sum(pa.amount) from payment_allocations pa join payments p on p.id=pa.payment_id where pa.document_type='sale' and pa.document_id=s.id and p.status='posted'),0)
        - coalesce((select sum(r.total) from sale_returns r where r.sale_id=s.id and r.status='posted' and r.settlement='adjust_balance'),0) else 0 end outstanding
    from sales s join customers c on c.id=s.customer_id where ${where} order by s.date desc, s.number desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; total: string; paid: string }>(sql`
    select count(*)::int n, coalesce(sum(case when s.status='posted' then s.total end),0) total, coalesce(sum(case when s.status='posted' then s.paid end),0) paid
    from sales s join customers c on c.id=s.customer_id where ${where}`);
  return (
    <div>
      <PageHeader title="Bills" crumbs={[{ label: "Bills" }]} description="Every bill you made. Click a bill number to print it or send it on WhatsApp."
        actions={s.permissions.has("sales.create") && <ButtonLink href="/pos"><ShoppingCart className="size-4" />New bill</ButtonLink>} />
      <div className="card overflow-hidden">
        <FilterBar period placeholder="Bill no., customer…" exportHref="/api/export/sales" pdfHref="/api/pdf/report/sales"
          selects={[{ name: "status", label: "Status", options: [{ value: "posted", label: "Saved" }, { value: "voided", label: "Cancelled" }, { value: "corrected", label: "Corrected" }] },
            { name: "type", label: "Type", options: [{ value: "cash", label: "Cash" }, { value: "credit", label: "Credit" }, { value: "partial", label: "Part paid" }] }]} />
        <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line bg-slate-50/60 px-4 py-2 text-sm">
          <span>{tot.n} invoices</span><span>Total <Money value={tot.total} className="font-semibold" /></span><span>Paid at time of bill <Money value={tot.paid} className="font-semibold" /></span>
        </div>
        {rows.length === 0 ? <EmptyState icon={<Receipt className="size-5" />} title="No bills match these filters" description="Change the period or search, or post a new sale." /> : (
          <Table>
            <thead><tr><th className="th">Bill</th><th className="th">Date</th><th className="th">Customer</th><th className="th">Type</th><th className="th text-right">Total</th><th className="th text-right">Paid at time of bill</th><th className="th text-right">Unpaid</th><th className="th">Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="td"><Link className="link" href={`/sales/${r.id}`}>{r.number}</Link>{r.has_stock_override && <Badge tone="warning" className="ml-1.5">sold without stock</Badge>}{r.has_provisional_cost && s.permissions.has("costs.view") && <Badge tone="warning" className="ml-1.5">cost not known</Badge>}</td>
                  <td className="td num whitespace-nowrap">{formatDate(r.date)}</td>
                  <td className="td"><Link className="hover:text-primary" href={`/customers/${r.customer_id}`}>{r.customer}</Link></td>
                  <td className="td capitalize">{say(r.sale_type)}</td>
                  <td className="td text-right"><Money value={r.total} /></td>
                  <td className="td text-right"><Money value={r.paid} /></td>
                  <td className="td text-right"><Money value={r.outstanding} colored /></td>
                  <td className="td"><StatusBadge status={r.status} /></td>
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
