import { notFound } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { todayPK } from "@/lib/dates";
import { D, round2 } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Alert, PageHeader } from "@/components/ui";
import { ReturnForm } from "@/components/returns/return-form";
import { saleReturnAction } from "../../actions";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("sales.return");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const sale = await db.query.sales.findFirst({ where: and(eq(schema.sales.id, id), eq(schema.sales.organizationId, s.organizationId)) });
  if (!sale) notFound();
  const rows = await db.execute<{ id: string; line_id: string; product: string; variant: string; batch_no: string | null; base_quantity: string; returned: string; gross: string; discount: string; inv_disc: string; tax: string; line_base: string; unit: string; is_override: boolean }>(sql`
    select a.id, sl.id line_id, p.name product, v.name variant, b.batch_no, a.base_quantity, a.is_override,
      coalesce((select sum(srl.base_quantity) from sale_return_lines srl join sale_returns sr on sr.id=srl.return_id where srl.allocation_id=a.id and sr.status='posted'),0) returned,
      sl.gross, sl.discount, sl.allocated_invoice_discount inv_disc, sl.tax, sl.base_quantity line_base, u.name unit
    from sale_allocations a join sale_lines sl on sl.id=a.sale_line_id join product_variants v on v.id=sl.variant_id join products p on p.id=v.product_id
    join units u on u.id=v.base_unit_id left join batches b on b.id=a.batch_id where sl.sale_id=${id} order by sl.line_no`);
  const accounts = (await db.select().from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, s.organizationId), eq(schema.moneyAccounts.status, "active")))).map((a) => ({ value: a.id, label: a.name }));
  return (
    <div className="max-w-5xl">
      <PageHeader title={`Return against ${sale.number}`} crumbs={[{ href: "/sales", label: "Sales" }, { href: `/sales/${id}`, label: sale.number }, { label: "Return" }]} description="Quantities are in each medicine's base unit. Credit uses the original prices, discounts and tax; COGS uses the original batch cost." />
      {sale.status !== "posted" ? <Alert tone="danger">Only saved bills can be returned.</Alert> : (
        <ReturnForm kind="sale" docId={id} today={todayPK()} minDate={sale.date} accounts={accounts} action={saleReturnAction as never} redirectBase="/sales/returns"
          rows={rows.map((r) => ({ id: r.id, label: `${r.product} — ${r.variant}`, batch: r.batch_no ?? "no batch (override)", unit: r.unit, max: Number(D(r.base_quantity).minus(r.returned)),
            unitValue: Number(round2(D(r.gross).minus(r.discount).minus(r.inv_disc).plus(r.tax).div(D(r.line_base)))), note: r.is_override && !r.batch_no ? "First fix this on the Sold without stock page, then return it." : undefined }))} />
      )}
    </div>
  );
}
