import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import { sql } from "drizzle-orm";
import { ClipboardList, PackagePlus } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging, likePattern, isUuid } from "@/lib/paging";
import { ButtonLink, EmptyState, Money, PageHeader, Pagination, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Purchases" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("purchases.view");
  const canCost = s.permissions.has("costs.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const { page, limit, offset } = paging(sp);
  const q = sp.q?.trim() ?? "";
  const where = sql`pu.organization_id=${s.organizationId} and pu.date between ${p.from} and ${p.to}
    ${q ? sql`and (pu.number ilike ${likePattern(q)} or sp.name ilike ${likePattern(q)} or coalesce(pu.supplier_invoice_no,'') ilike ${likePattern(q)})` : sql``}
    ${["posted", "voided", "corrected"].includes(sp.status ?? "") ? sql`and pu.status=${sp.status}` : sql``}
    ${["cash", "credit", "partial"].includes(sp.type ?? "") ? sql`and pu.payment_type=${sp.type}` : sql``}
    ${isUuid(sp.supplier) ? sql`and pu.supplier_id=${sp.supplier}` : sql``}`;
  const rows = await db.execute<{ id: string; number: string; date: string; supplier: string; supplier_id: string; supplier_invoice_no: string | null; payment_type: string; total: string; paid: string; status: string; lines: number }>(sql`
    select pu.id, pu.number, pu.date, sp.name supplier, sp.id supplier_id, pu.supplier_invoice_no, pu.payment_type, pu.total, pu.paid, pu.status, (select count(*)::int from purchase_lines l where l.purchase_id=pu.id) lines
    from purchases pu join suppliers sp on sp.id=pu.supplier_id where ${where} order by pu.date desc, pu.number desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; total: string }>(sql`select count(*)::int n, coalesce(sum(case when pu.status='posted' then pu.total end),0) total from purchases pu join suppliers sp on sp.id=pu.supplier_id where ${where}`);
  return (
    <div>
      <PageHeader title="Purchase bills" crumbs={[{ label: "Purchases" }]} actions={s.permissions.has("purchases.create") && <ButtonLink href="/purchases/new"><PackagePlus className="size-4" />New purchase</ButtonLink>} />
      <div className="card overflow-hidden">
        <FilterBar period placeholder="Number, supplier, supplier's bill no.…" exportHref={canCost ? "/api/export/purchases" : undefined}
          selects={[{ name: "status", label: "Status", options: [{ value: "posted", label: "Saved" }, { value: "voided", label: "Cancelled" }, { value: "corrected", label: "Corrected" }] }, { name: "type", label: "Payment", options: [{ value: "cash", label: "Cash" }, { value: "credit", label: "Credit" }, { value: "partial", label: "Part paid" }] }]} />
        {canCost && <div className="border-b border-line bg-slate-50/60 px-4 py-2 text-sm">{tot.n} purchases · total <Money value={tot.total} className="font-semibold" /></div>}
        {rows.length === 0 ? <EmptyState icon={<ClipboardList className="size-5" />} title="No purchases in this period" /> : (
          <Table>
            <thead><tr><th className="th">Purchase</th><th className="th">Date</th><th className="th">Supplier</th><th className="th">Supplier inv.</th><th className="th">Type</th><th className="th text-right">Lines</th>{canCost && <><th className="th text-right">Total</th><th className="th text-right">Paid</th></>}<th className="th">Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="td"><Link className="link" href={`/purchases/${r.id}`}>{r.number}</Link></td><td className="td num">{formatDate(r.date)}</td>
                <td className="td"><Link className="hover:text-primary" href={`/suppliers/${r.supplier_id}`}>{r.supplier}</Link></td><td className="td">{r.supplier_invoice_no ?? "—"}</td>
                <td className="td capitalize">{say(r.payment_type)}</td><td className="td num text-right">{r.lines}</td>
                {canCost && <><td className="td text-right"><Money value={r.total} /></td><td className="td text-right"><Money value={r.paid} /></td></>}
                <td className="td"><StatusBadge status={r.status} /></td>
              </tr>))}</tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
