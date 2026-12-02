import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import { notFound } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { Pencil, Printer, Undo2 } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { purchaseOutstanding, purchaseVoidImpact } from "@/server/purchasing/purchases";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney, formatQty, D } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Alert, ButtonLink, Card, DL, Money, PageHeader, StatusBadge, Table } from "@/components/ui";
import { ReasonAction } from "@/components/client/forms";
import { voidPurchaseAction } from "../actions";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("purchases.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const p = await db.query.purchases.findFirst({ where: and(eq(schema.purchases.id, id), eq(schema.purchases.organizationId, s.organizationId)) });
  if (!p) notFound();
  const canCost = s.permissions.has("costs.view");
  const sup = (await db.query.suppliers.findFirst({ where: eq(schema.suppliers.id, p.supplierId) }))!;
  const lines = (await db.select().from(schema.purchaseLines).where(eq(schema.purchaseLines.purchaseId, id))).sort((a, b) => a.lineNo - b.lineNo);
  const batches = await db.execute<{ id: string; available_qty: string; status: string }>(sql`select id, available_qty, status from batches where purchase_id=${id}`);
  const returns = await db.select().from(schema.purchaseReturns).where(eq(schema.purchaseReturns.purchaseId, id));
  const payments = await db.execute<{ id: string; number: string; date: string; amount: string; status: string }>(sql`select p.id, p.number, p.date, pa.amount, p.status from payment_allocations pa join payments p on p.id=pa.payment_id where pa.document_type='purchase' and pa.document_id=${id}`);
  const outstanding = p.status === "posted" ? await purchaseOutstanding(db, id) : D(0);
  const ctx = { organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions };
  const impact = p.status === "posted" && s.permissions.has("purchases.correct") ? await purchaseVoidImpact(db, ctx, id) : null;
  return (
    <div className="space-y-4">
      <PageHeader title={`Purchase ${p.number}`} crumbs={[{ href: "/purchases", label: "Purchases" }, { label: p.number }]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={p.status} /><span className="capitalize">{say(p.paymentType)}</span> · {formatDate(p.date)} · saved {formatDateTime(p.createdAt)}</span>}
        actions={<>
          {canCost && <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/purchase/${id}`} target="_blank" rel="noopener"><Printer className="size-4" />PDF</a>}
          {p.status === "posted" && s.permissions.has("purchases.return") && <ButtonLink variant="secondary" href={`/purchases/${id}/return`}><Undo2 className="size-4" />Return</ButtonLink>}
          {impact && impact.blockers.length === 0 && <ButtonLink variant="secondary" href={`/purchases/new?correct=${id}`}><Pencil className="size-4" />Correct</ButtonLink>}
          {impact && <ReasonAction label="Cancel" title={`Cancel ${p.number}`} confirmLabel="Cancel purchase" action={voidPurchaseAction.bind(null, id)}
            impact={impact.blockers.length ? <Alert tone="danger" title="Cannot void or correct yet">{impact.blockers.map((b) => <p key={b}>{b}</p>)}</Alert> : <Alert tone="warning" title="Impact preview"><p>Removes {impact.impact.stockRemoved.length} batch(es) from stock, reverses the payable and {formatMoney(impact.impact.immediatePaymentReversed)} paid at purchase.</p></Alert>} />}
        </>} />
      {p.status !== "posted" && <Alert tone="warning" title={`This purchase is ${p.status}`}>{p.correctionReason}</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Supplier"><p className="font-semibold"><Link className="link" href={`/suppliers/${sup.id}`}>{sup.name}</Link></p><p className="text-sm text-muted">{[sup.code, sup.phone, sup.city].filter(Boolean).join(" · ")}</p>
          <div className="mt-3"><DL items={[["Supplier's bill no.", p.supplierInvoiceNo], ["Notes", p.notes], ["Freight / bilty", D(p.freight).gt(0) ? `${formatMoney(p.freight)} — ${p.freightTreatment === "capitalize" ? "added to stock cost" : "expensed"}${p.freightOnSupplierBill ? " (on supplier bill)" : ""}` : "—"]]} /></div></Card>
        {canCost ? <Card title="Amounts"><DL items={[["Subtotal", formatMoney(p.subtotal)], ["Discount on whole bill", formatMoney(p.invoiceDiscount)], ["Tax", formatMoney(p.tax)], ["Total to pay supplier", <strong key="t">{formatMoney(p.total)}</strong>], ["Paid at purchase", formatMoney(p.paid)], ["Outstanding now", <strong key="o">{formatMoney(outstanding)}</strong>]]} /></Card>
          : <Card title="Amounts"><p className="text-sm text-muted">Purchase costs are restricted to authorized users.</p></Card>}
      </div>
      <Card title="Lines & batches" padded={false}>
        <Table>
          <thead><tr><th className="th">#</th><th className="th">Medicine</th><th className="th">Batch</th><th className="th">Expiry</th><th className="th text-right">Qty</th>{canCost && <><th className="th text-right">Rate</th><th className="th text-right">Final</th><th className="th text-right">Total buying cost</th><th className="th text-right">Buying cost per unit</th></>}<th className="th text-right">Still in batch</th></tr></thead>
          <tbody>{lines.map((l) => { const sn = l.snapshot as { product: string; variant: string; unit: string }; const b = batches.find((x) => x.id === l.batchId); return (
            <tr key={l.id}><td className="td num">{l.lineNo}</td><td className="td">{sn.product} <span className="text-muted">{sn.variant}</span></td>
              <td className="td">{l.batchId ? <Link className="link" href={`/inventory/batches/${l.batchId}`}>{l.batchNo}</Link> : l.batchNo}</td><td className="td num">{l.expiryDate ? formatDate(l.expiryDate) : "—"}</td>
              <td className="td num text-right">{formatQty(l.quantity)} {sn.unit}</td>
              {canCost && <><td className="td text-right"><Money value={l.rate} /></td><td className="td text-right"><Money value={l.net} /></td><td className="td text-right"><Money value={l.landedCost} /></td><td className="td text-right"><Money value={l.unitCost} /></td></>}
              <td className="td num text-right">{b ? formatQty(b.available_qty) : "—"} {b && b.status !== "active" && <StatusBadge status={b.status} />}</td></tr>); })}</tbody>
        </Table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Payments" padded={false}>{payments.length === 0 ? <p className="p-4 text-sm text-muted">No payments yet.</p> : <Table><tbody>{payments.map((x) => <tr key={x.id}><td className="td"><Link className="link" href={`/payments/${x.id}`}>{x.number}</Link> {x.status !== "posted" && <StatusBadge status={x.status} />}</td><td className="td num">{formatDate(x.date)}</td><td className="td text-right"><Money value={x.amount} /></td></tr>)}</tbody></Table>}</Card>
        <Card title="Returns" padded={false}>{returns.length === 0 ? <p className="p-4 text-sm text-muted">No returns.</p> : <Table><tbody>{returns.map((x) => <tr key={x.id}><td className="td"><Link className="link" href={`/purchases/returns/${x.id}`}>{x.number}</Link></td><td className="td num">{formatDate(x.date)}</td><td className="td">{x.reason}</td><td className="td text-right">{canCost && <Money value={x.total} />}</td></tr>)}</tbody></Table>}</Card>
      </div>
    </div>
  );
}
