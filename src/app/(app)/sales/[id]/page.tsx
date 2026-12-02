import Link from "next/link";
import { signOff } from "@/server/saas/branding";
import { say, sayAction } from "@/lib/words";
import { notFound } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { FileText, Pencil, Printer, Undo2 } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { saleOutstanding, saleVoidImpact } from "@/server/sales/sales";
import { customerBalance } from "@/server/accounting/ledger";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney, formatQty, D } from "@/lib/money";
import { waLink } from "@/lib/whatsapp";
import { isUuid } from "@/lib/paging";
import { Alert, Badge, ButtonLink, Card, DL, Money, PageHeader, StatusBadge, Table } from "@/components/ui";
import { ReasonAction } from "@/components/client/forms";
import { ShareDocument } from "@/components/client/share";
import { voidSaleAction } from "../actions";

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("sales.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const sale = await db.query.sales.findFirst({ where: and(eq(schema.sales.id, id), eq(schema.sales.organizationId, s.organizationId)) });
  if (!sale) notFound();
  const canCost = s.permissions.has("costs.view");
  const canProfit = s.permissions.has("profit.view");
  const customer = (await db.query.customers.findFirst({ where: eq(schema.customers.id, sale.customerId) }))!;
  const lines = (await db.select().from(schema.saleLines).where(eq(schema.saleLines.saleId, id))).sort((a, b) => a.lineNo - b.lineNo);
  const allocs = lines.length ? await db.execute<{ id: string; sale_line_id: string; batch_no: string | null; expiry_date: string | null; base_quantity: string; unit_cost: string | null; cost: string; cost_provisional: boolean; is_override: boolean }>(sql`
    select a.id, a.sale_line_id, b.batch_no, b.expiry_date, a.base_quantity, a.unit_cost, a.cost, a.cost_provisional, a.is_override from sale_allocations a left join batches b on b.id=a.batch_id
    where a.sale_line_id in ${lines.map((l) => l.id)}`) : [];
  const units = await db.select().from(schema.units).where(inArray(schema.units.id, [...new Set(lines.map((l) => l.unitId))].concat(["00000000-0000-0000-0000-000000000000"])));
  const payments = await db.execute<{ id: string; number: string; date: string; amount: string; method: string; status: string }>(sql`
    select p.id, p.number, p.date, pa.amount, p.method, p.status from payment_allocations pa join payments p on p.id=pa.payment_id where pa.document_type='sale' and pa.document_id=${id} order by p.date`);
  const returns = await db.select().from(schema.saleReturns).where(eq(schema.saleReturns.saleId, id));
  const revisions = await db.execute<{ action: string; reason: string; created_at: string; replacement_id: string | null; original_id: string; user: string | null }>(sql`
    select r.action, r.reason, r.created_at, r.replacement_id, r.original_id, u.name "user" from document_revisions r left join users u on u.id=r.created_by
    where r.document_type='sale' and (r.original_id=${id} or r.replacement_id=${id}) order by r.created_at`);
  const outstanding = sale.status === "posted" ? await saleOutstanding(db, id) : D(0);
  const currentBalance = await customerBalance(db, s.organizationId, customer.id);
  const impact = sale.status === "posted" && s.permissions.has("sales.correct") ? await saleVoidImpact(db, { organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions }, id) : null;
  const unitName = (uid: string) => units.find((u) => u.id === uid)?.name ?? "";
  const snap = sale.snapshot as { customer?: { name?: string } } | null;
  const summary = `${customer.name}, invoice ${sale.number} dated ${formatDate(sale.date)}: total ${formatMoney(sale.total)}, paid ${formatMoney(sale.paid)}, previous balance ${formatMoney(sale.previousBalance)}, grand balance ${formatMoney(sale.grandBalance)}. — ${await signOff(s.organizationId)}`;

  return (
    <div className="space-y-4">
      <PageHeader title={`Bill ${sale.number}`} crumbs={[{ href: "/sales", label: "Bills" }, { label: sale.number }]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={sale.status} /><span className="capitalize">{say(sale.saleType)}</span> · {formatDate(sale.date)} · saved {formatDateTime(sale.createdAt)}</span>}
        actions={<>
          <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/sale/${id}?size=A4`} target="_blank" rel="noopener"><Printer className="size-4" />A4</a>
          <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/sale/${id}?size=A5`} target="_blank" rel="noopener"><FileText className="size-4" />A5</a>
          {sale.status === "posted" && s.permissions.has("sales.return") && <ButtonLink variant="secondary" href={`/sales/${id}/return`}><Undo2 className="size-4" />Return</ButtonLink>}
          {sale.status === "posted" && s.permissions.has("sales.correct") && <ButtonLink variant="secondary" href={`/pos?correct=${id}`}><Pencil className="size-4" />Correct</ButtonLink>}
          {impact && (
            <ReasonAction label="Cancel" title={`Cancel ${sale.number}`} confirmLabel="Cancel bill" action={voidSaleAction.bind(null, id)}
              description="Cancelling puts the stock back and removes the sale and any payment taken with it. The bill is kept in the records as cancelled."
              impact={impact.blockers.length ? <Alert tone="danger" title="Cannot void yet">{impact.blockers.map((b) => <p key={b}>{b}</p>)}</Alert> : (
                <Alert tone="warning" title="Impact preview">
                  <p>Receivable reduced by {formatMoney(impact.impact.receivableReducedBy)}; payment reversed {formatMoney(impact.impact.immediatePaymentReversed)}.</p>
                  <p>Stock restored to the original batches on {impact.impact.stockRestored.length} line(s).</p>
                </Alert>
              )} />
          )}
        </>} />

      {sale.status !== "posted" && <Alert tone="warning" title={`This invoice is ${sale.status}`}>{sale.correctionReason}</Alert>}
      {sale.hasStockOverride && <Alert tone="warning" title="Sold without enough stock">Check and fix it on the Sold without stock page.</Alert>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Customer" className="lg:col-span-1">
          <p className="font-semibold"><Link className="link" href={`/customers/${customer.id}`}>{customer.name}</Link></p>
          <p className="text-sm text-muted">{[customer.code, customer.farmName, customer.phone, customer.city].filter(Boolean).join(" · ")}</p>
          {snap?.customer?.name && snap.customer.name !== customer.name && <p className="mt-1 text-xs text-muted">Name on invoice: {snap.customer.name}</p>}
          <div className="mt-3"><DL items={[["Received from", sale.receivedFrom], ["Note", sale.narration], ["Balance now", <Money key="b" value={currentBalance.toString()} />]]} /></div>
        </Card>
        <Card title="Balances after this bill" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-4">
            {[["Bill total", sale.total], ["Paid now", sale.paid], ["Old balance", sale.previousBalance], ["Unpaid on bill", outstanding.toString()]].map(([k, v]) => (
              <div key={k}><p className="text-xs text-muted">{k}</p><p className="num text-lg font-bold"><Money value={v} /></p></div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-navy px-4 py-3 text-white"><span className="text-xs font-semibold uppercase tracking-wide">Total balance after this bill</span><span className="num text-xl font-bold">{formatMoney(sale.grandBalance)}</span></div>
          <div className="mt-3"><ShareDocument pdfUrl={`/api/pdf/sale/${id}?size=A4`} fileName={`${sale.number}.pdf`} waHref={waLink(customer.whatsapp || customer.phone, summary)} summary={summary} /></div>
        </Card>
      </div>

      <Card title="Lines" padded={false}>
        <Table>
          <thead><tr><th className="th">#</th><th className="th">Medicine</th><th className="th">Batches</th><th className="th text-right">Qty</th><th className="th text-right">Rate</th><th className="th text-right">Discount</th><th className="th text-right">Amount</th>{canCost && <th className="th text-right">Buying cost</th>}{canProfit && <th className="th text-right">Profit %</th>}</tr></thead>
          <tbody>
            {lines.map((l) => {
              const sn = l.snapshot as { product?: string; variant?: string };
              const la = allocs.filter((a) => a.sale_line_id === l.id);
              return (
                <tr key={l.id}>
                  <td className="td num">{l.lineNo}</td>
                  <td className="td"><span className="font-medium">{sn?.product}</span> <span className="text-muted">{sn?.variant}</span>{l.priceSource === "override" && <Badge tone="warning" className="ml-1.5">rate changed</Badge>}</td>
                  <td className="td text-xs">{la.map((a) => <div key={a.id}>{a.batch_no ?? <Badge tone="warning">no batch (sold without stock)</Badge>} · {formatQty(D(a.base_quantity))}{a.expiry_date && <span className="text-muted"> · exp {formatDate(a.expiry_date)}</span>}{canCost && a.cost_provisional && <Badge tone="warning" className="ml-1">cost not known</Badge>}</div>)}</td>
                  <td className="td text-right num">{formatQty(l.quantity)} {unitName(l.unitId)}</td>
                  <td className="td text-right"><Money value={l.rate} /></td>
                  <td className="td text-right"><Money value={l.discount} /></td>
                  <td className="td text-right font-semibold"><Money value={l.net} /></td>
                  {canCost && <td className="td text-right"><Money value={l.cogs} /></td>}
                  {canProfit && <td className="td text-right"><Money value={D(l.net).minus(l.allocatedInvoiceDiscount).minus(l.cogs).toString()} colored /></td>}
                </tr>
              );
            })}
          </tbody>
          <tfoot className="text-sm">
            {[["Total", sale.grossTotal], ["Line discounts", sale.lineDiscountTotal], ["Subtotal", sale.subtotal], ["Discount on whole bill", sale.invoiceDiscount], ["Tax", sale.tax], ["Bill total", sale.total]].filter(([, v]) => v !== "0.00" || true).map(([k, v]) => (
              <tr key={k}><td colSpan={6} className="px-3 py-1 text-right text-muted">{k}</td><td className="num px-3 py-1 text-right font-semibold">{formatMoney(v)}</td>{canCost && <td />}{canProfit && <td />}</tr>
            ))}
            {canProfit && <tr><td colSpan={6} className="px-3 py-1 text-right text-muted">Profit on this bill</td><td className="num px-3 py-1 text-right font-semibold">{formatMoney(D(sale.total).minus(sale.tax).minus(sale.cogs))}</td><td /><td /></tr>}
          </tfoot>
        </Table>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Payments for this bill" padded={false}>
          {payments.length === 0 ? <p className="p-4 text-sm text-muted">No payments for this bill yet.</p> : (
            <Table><thead><tr><th className="th">Payment</th><th className="th">Date</th><th className="th">Method</th><th className="th text-right">Amount</th></tr></thead>
              <tbody>{payments.map((p) => <tr key={p.id + p.amount}><td className="td"><Link className="link" href={`/payments/${p.id}`}>{p.number}</Link> {p.status !== "posted" && <StatusBadge status={p.status} />}</td><td className="td num">{formatDate(p.date)}</td><td className="td capitalize">{say(p.method)}</td><td className="td text-right"><Money value={p.amount} /></td></tr>)}</tbody></Table>
          )}
        </Card>
        <Card title="Returns & corrections" padded={false}>
          {returns.length === 0 && revisions.length === 0 ? <p className="p-4 text-sm text-muted">No returns or corrections.</p> : (
            <ul className="divide-y divide-line text-sm">
              {returns.map((r) => <li key={r.id} className="flex justify-between px-4 py-2"><span><Link className="link" href={`/sales/returns/${r.id}`}>{r.number}</Link> · {formatDate(r.date)} · {r.reason}</span><Money value={r.total} /></li>)}
              {revisions.map((r, i) => (
                <li key={i} className="px-4 py-2"><Badge tone="warning">{r.action}</Badge> by {r.user ?? "system"} on {formatDateTime(r.created_at)} — {r.reason}
                  {r.replacement_id && r.replacement_id !== id && <> · <Link className="link" href={`/sales/${r.replacement_id}`}>see corrected bill</Link></>}
                  {r.replacement_id === id && <> · <Link className="link" href={`/sales/${r.original_id}`}>see original</Link></>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
