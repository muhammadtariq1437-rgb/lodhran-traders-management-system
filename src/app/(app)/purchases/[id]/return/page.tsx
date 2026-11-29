import { notFound } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { todayPK } from "@/lib/dates";
import { D } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Alert, PageHeader } from "@/components/ui";
import { ReturnForm } from "@/components/returns/return-form";
import { purchaseReturnAction } from "../../actions";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("purchases.return");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const p = await db.query.purchases.findFirst({ where: and(eq(schema.purchases.id, id), eq(schema.purchases.organizationId, s.organizationId)) });
  if (!p) notFound();
  const rows = await db.execute<{ id: string; product: string; variant: string; batch_no: string; base_quantity: string; returned: string; available: string; net: string; inv_disc: string; tax: string; unit: string; status: string; expiry_date: string | null }>(sql`
    select pl.id, pr.name product, v.name variant, pl.batch_no, pl.base_quantity, b.available_qty available, b.status, b.expiry_date,
      coalesce((select sum(l.base_quantity) from purchase_return_lines l join purchase_returns r on r.id=l.return_id where l.purchase_line_id=pl.id and r.status='posted'),0) returned,
      pl.net, pl.allocated_invoice_discount inv_disc, pl.allocated_tax tax, u.name unit
    from purchase_lines pl join product_variants v on v.id=pl.variant_id join products pr on pr.id=v.product_id join units u on u.id=v.base_unit_id join batches b on b.id=pl.batch_id
    where pl.purchase_id=${id} order by pl.line_no`);
  const accounts = (await db.select().from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, s.organizationId), eq(schema.moneyAccounts.status, "active")))).map((a) => ({ value: a.id, label: a.name }));
  return (
    <div className="max-w-5xl">
      <PageHeader title={`Return to supplier — ${p.number}`} crumbs={[{ href: "/purchases", label: "Purchases" }, { href: `/purchases/${id}`, label: p.number }, { label: "Return" }]} description="Expired or quarantined stock can be returned to the supplier. Credit is the billed cost; any capitalized freight not recovered is recorded as an inventory loss." />
      {p.status !== "posted" ? <Alert tone="danger">Only posted purchases can be returned.</Alert> : (
        <ReturnForm kind="purchase" docId={id} today={todayPK()} minDate={p.date} accounts={accounts} action={purchaseReturnAction as never} redirectBase="/purchases/returns"
          rows={rows.map((r) => ({ id: r.id, label: `${r.product} — ${r.variant}`, batch: `${r.batch_no}${r.status !== "active" ? ` (${r.status})` : ""}`, unit: r.unit, max: Math.max(0, Math.min(Number(D(r.base_quantity).minus(r.returned)), Number(r.available))),
            unitValue: !s.permissions.has("costs.view") ? 0 : Number(D(r.net).minus(r.inv_disc).plus(r.tax).div(D(r.base_quantity)).toFixed(4)) }))} />
      )}
    </div>
  );
}
