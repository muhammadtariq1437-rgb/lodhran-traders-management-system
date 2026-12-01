import { and, eq, sql } from "drizzle-orm";
import { say } from "@/lib/words";
import { db, schema } from "@/db";
import { NotFoundError, PermissionError } from "@/lib/errors";
import { formatDate } from "@/lib/dates";
import { formatMoney, formatQty, D } from "@/lib/money";
import type { AppSettings } from "@/lib/settings-schema";
import type { SessionUser } from "../auth";
import type { PdfSpec } from "./document";
import { partyStatement } from "../reports/statements";

const fm = (v: string | number | null | undefined) => formatMoney(v ?? 0, { currency: false });
const PKR = (v: string | number | null | undefined) => formatMoney(v ?? 0);

function need(s: SessionUser, p: Parameters<SessionUser["permissions"]["has"]>[0]) { if (!s.permissions.has(p)) throw new PermissionError(); }

export async function saleSpec(s: SessionUser, id: string, size: "A4" | "A5", settings: AppSettings): Promise<PdfSpec> {
  need(s, "sales.view");
  const sale = await db.query.sales.findFirst({ where: and(eq(schema.sales.id, id), eq(schema.sales.organizationId, s.organizationId)) });
  if (!sale) throw new NotFoundError();
  const snap = (sale.snapshot ?? {}) as { customer?: { name: string; code: string; farmName?: string; phone?: string; address?: string; city?: string }; lines?: { product: string; variant: string; batches: string[]; unit: string; quantity: string; rate: string; discount: string; amount: string }[]; totals?: { taxLabel?: string }; receiptNumber?: string };
  const showBatch = settings.documents.showBatchOnInvoice;
  const c = snap.customer;
  const anyDiscount = (snap.lines ?? []).some((l) => Number(l.discount) > 0);
  const columns = [
    { key: "no", label: "No.", width: 5, align: "center" as const },
    { key: "detail", label: "Detail", width: showBatch ? 36 : 44 },
    ...(showBatch ? [{ key: "batch", label: "Batch", width: 12 }] : []),
    { key: "qty", label: "Qty", width: 11, align: "right" as const },
    { key: "rate", label: "Rate", width: 12, align: "right" as const },
    ...(anyDiscount ? [{ key: "disc", label: "Disc.", width: 9, align: "right" as const }] : []),
    { key: "amount", label: "Amount", width: 15, align: "right" as const },
  ];
  const totals: PdfSpec["totals"] = [
    { label: "Subtotal", value: PKR(sale.subtotal) },
    ...(D(sale.invoiceDiscount).gt(0) ? [{ label: "Discount on whole bill", value: `-${PKR(sale.invoiceDiscount)}` }] : []),
    ...(D(sale.tax).gt(0) ? [{ label: snap.totals?.taxLabel ?? "Tax", value: PKR(sale.tax) }] : []),
    { label: "Bill total", value: PKR(sale.total), strong: true },
    { label: "Paid", value: PKR(sale.paid) },
    { label: "Left to pay on this bill", value: PKR(sale.invoiceBalance) },
    { label: "Old balance", value: PKR(sale.previousBalance) },
    { label: "TOTAL BALANCE (OLD + THIS BILL)", value: PKR(sale.grandBalance), highlight: true },
  ];
  return {
    title: "Sale Bill", number: sale.number, date: formatDate(sale.date), size, showStamp: settings.documents.showStamp,
    status: sale.status !== "posted" ? sale.status.toUpperCase() : undefined,
    party: { label: "Customer name", name: c?.name ?? "", lines: [[c?.farmName, c?.code].filter(Boolean).join(" · "), [c?.phone, c?.address, c?.city].filter(Boolean).join(" · ")] },
    fields: [["Received from", sale.receivedFrom ?? ""], ["Note", sale.narration ?? ""], ["Payment", say(sale.saleType) + (snap.receiptNumber ? ` · Receipt ${snap.receiptNumber}` : "")]],
    columns,
    rows: (snap.lines ?? []).map((l, i) => ({ no: String(i + 1), detail: `${l.product} — ${l.variant}`, batch: l.batches.join(", "), qty: `${formatQty(l.quantity)} ${l.unit}`, rate: fm(l.rate), disc: Number(l.discount) ? fm(l.discount) : "", amount: fm(l.amount) })),
    totals,
    notes: [
      "Balances are as on the date of this bill. Later payments are not included.",
      settings.documents.invoiceNotes, settings.documents.terms,
      sale.status !== "posted" ? `This invoice was ${sale.status}: ${sale.correctionReason ?? ""}` : "",
    ],
  };
}

export async function purchaseSpec(s: SessionUser, id: string, size: "A4" | "A5", settings: AppSettings): Promise<PdfSpec> {
  need(s, "purchases.view"); need(s, "costs.view");
  const p = await db.query.purchases.findFirst({ where: and(eq(schema.purchases.id, id), eq(schema.purchases.organizationId, s.organizationId)) });
  if (!p) throw new NotFoundError();
  const sup = (await db.query.suppliers.findFirst({ where: eq(schema.suppliers.id, p.supplierId) }))!;
  const lines = (await db.select().from(schema.purchaseLines).where(eq(schema.purchaseLines.purchaseId, id))).sort((a, b) => a.lineNo - b.lineNo);
  return {
    title: "Purchase Bill", number: p.number, date: formatDate(p.date), size, status: p.status !== "posted" ? p.status.toUpperCase() : undefined,
    party: { label: "Supplier", name: sup.name, lines: [[sup.code, sup.phone, sup.city].filter(Boolean).join(" · ")] },
    fields: [["Supplier's bill no.", p.supplierInvoiceNo ?? ""], ["Payment type", p.paymentType.toUpperCase()], ["Freight / bilty", D(p.freight).gt(0) ? `${PKR(p.freight)} (${p.freightTreatment === "capitalize" ? "added to stock cost" : "expensed"})` : "—"], ["Notes", p.notes ?? ""]],
    columns: [
      { key: "no", label: "No.", width: 5, align: "center" }, { key: "detail", label: "Detail", width: 33 }, { key: "batch", label: "Batch / expiry", width: 18 },
      { key: "qty", label: "Qty", width: 11, align: "right" }, { key: "rate", label: "Rate", width: 11, align: "right" }, { key: "disc", label: "Disc.", width: 8, align: "right" }, { key: "amount", label: "Amount", width: 14, align: "right" },
    ],
    rows: lines.map((l, i) => { const sn = l.snapshot as { product: string; variant: string; unit: string }; return { no: String(i + 1), detail: `${sn.product} — ${sn.variant}`, batch: `${l.batchNo}${l.expiryDate ? " · " + formatDate(l.expiryDate) : ""}`, qty: `${formatQty(l.quantity)} ${sn.unit}`, rate: fm(l.rate), disc: D(l.discount).gt(0) ? fm(l.discount) : "", amount: fm(l.net) }; }),
    totals: [
      { label: "Subtotal", value: PKR(p.subtotal) },
      ...(D(p.invoiceDiscount).gt(0) ? [{ label: "Discount on whole bill", value: `-${PKR(p.invoiceDiscount)}` }] : []),
      ...(D(p.tax).gt(0) ? [{ label: "Tax", value: PKR(p.tax) }] : []),
      ...(p.freightOnSupplierBill && D(p.freight).gt(0) ? [{ label: "Freight on bill", value: PKR(p.freight) }] : []),
      { label: "Total to pay supplier", value: PKR(p.total), strong: true }, { label: "Paid", value: PKR(p.paid) },
      { label: "LEFT TO PAY ON THIS BILL", value: PKR(D(p.total).minus(p.paid).toString()), highlight: true },
    ],
  };
}

export async function paymentSpec(s: SessionUser, id: string, size: "A4" | "A5", settings: AppSettings): Promise<PdfSpec> {
  need(s, "payments.view");
  const p = await db.query.payments.findFirst({ where: and(eq(schema.payments.id, id), eq(schema.payments.organizationId, s.organizationId)) });
  if (!p) throw new NotFoundError();
  const party = p.partyType === "customer" ? await db.query.customers.findFirst({ where: eq(schema.customers.id, p.partyId) }) : await db.query.suppliers.findFirst({ where: eq(schema.suppliers.id, p.partyId) });
  const acc = await db.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.id, p.moneyAccountId) });
  const allocs = await db.execute<{ number: string; amount: string }>(sql`select coalesce(s.number, pu.number) number, pa.amount from payment_allocations pa left join sales s on s.id=pa.document_id and pa.document_type='sale' left join purchases pu on pu.id=pa.document_id and pa.document_type='purchase' where pa.payment_id=${id}`);
  const titles: Record<string, string> = { receipt: "Payment Receipt", supplier_payment: "Payment Slip", customer_refund: "Refund Slip", supplier_refund: "Refund Receipt" };
  const allocated = allocs.reduce((a, x) => a.plus(x.amount), D(0));
  return {
    title: titles[p.kind] ?? "Slip", number: p.number, date: formatDate(p.date), size, showStamp: settings.documents.showStamp, status: p.status !== "posted" ? p.status.toUpperCase() : undefined,
    party: { label: p.kind === "receipt" || p.kind === "supplier_refund" ? "Received from" : "Paid to", name: party?.name ?? "", lines: [[party?.code, party?.phone].filter(Boolean).join(" · ")] },
    fields: [["Method", p.method.replace(/_/g, " ").toUpperCase()], ["Account", acc?.name ?? ""], ["Reference", p.reference ?? ""], ["Note", p.narration ?? ""]],
    columns: [{ key: "detail", label: "Detail", width: 70 }, { key: "amount", label: "Amount", width: 30, align: "right" }],
    rows: [...allocs.map((a) => ({ detail: `For bill ${a.number}`, amount: fm(a.amount) })), ...(D(p.amount).minus(allocated).gt(0) ? [{ detail: allocs.length ? "Added to the account balance" : "On account", amount: fm(D(p.amount).minus(allocated).toString()) }] : [])],
    totals: [{ label: "TOTAL", value: PKR(p.amount), highlight: true }],
    notes: ["This is a payment record, not a tax invoice."],
  };
}

export async function expenseSpec(s: SessionUser, id: string, size: "A4" | "A5"): Promise<PdfSpec> {
  need(s, "expenses.view");
  const e = await db.query.expenses.findFirst({ where: and(eq(schema.expenses.id, id), eq(schema.expenses.organizationId, s.organizationId)) });
  if (!e) throw new NotFoundError();
  const cat = await db.query.expenseCategories.findFirst({ where: eq(schema.expenseCategories.id, e.categoryId) });
  const acc = await db.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.id, e.moneyAccountId) });
  return {
    title: "Expense Slip", number: e.number, date: formatDate(e.date), size, status: e.status !== "posted" ? e.status.toUpperCase() : undefined,
    party: { label: "Paid to", name: e.payee ?? "—", lines: [] },
    fields: [["Category", cat?.name ?? ""], ["Paid from", acc?.name ?? ""], ["Method", e.method.replace(/_/g, " ").toUpperCase()], ["Note", e.narration ?? ""]],
    columns: [{ key: "detail", label: "Detail", width: 70 }, { key: "amount", label: "Amount", width: 30, align: "right" }],
    rows: [{ detail: e.description, amount: fm(e.amount) }],
    totals: [{ label: "TOTAL", value: PKR(e.amount), highlight: true }],
  };
}

export async function saleReturnSpec(s: SessionUser, id: string, size: "A4" | "A5", settings: AppSettings): Promise<PdfSpec> {
  need(s, "sales.view");
  const r = await db.query.saleReturns.findFirst({ where: and(eq(schema.saleReturns.id, id), eq(schema.saleReturns.organizationId, s.organizationId)) });
  if (!r) throw new NotFoundError();
  const sale = (await db.query.sales.findFirst({ where: eq(schema.sales.id, r.saleId) }))!;
  const c = (await db.query.customers.findFirst({ where: eq(schema.customers.id, r.customerId) }))!;
  const lines = await db.execute<{ product: string; variant: string; batch_no: string | null; base_quantity: string; amount: string; disposition: string }>(sql`
    select p.name product, v.name variant, b.batch_no, l.base_quantity, l.amount, l.disposition from sale_return_lines l join product_variants v on v.id=l.variant_id join products p on p.id=v.product_id left join batches b on b.id=l.batch_id where l.return_id=${id}`);
  return {
    title: "Sales Return", number: r.number, date: formatDate(r.date), size, showStamp: settings.documents.showStamp,
    party: { label: "Customer name", name: c.name, lines: [c.code] },
    fields: [["Original bill", sale.number], ["Reason", r.reason], ["How it was settled", r.settlement === "refund" ? "Refunded" : "Adjusted against balance"]],
    columns: [{ key: "detail", label: "Detail", width: 40 }, { key: "batch", label: "Batch", width: 16 }, { key: "qty", label: "Qty", width: 12, align: "right" }, { key: "disp", label: "Condition", width: 14 }, { key: "amount", label: "Amount", width: 18, align: "right" }],
    rows: lines.map((l) => ({ detail: `${l.product} — ${l.variant}`, batch: l.batch_no ?? "—", qty: formatQty(l.base_quantity), disp: l.disposition, amount: fm(l.amount) })),
    totals: [...(D(r.tax).gt(0) ? [{ label: "Tax reversed", value: PKR(r.tax) }] : []), { label: "RETURN CREDIT", value: PKR(r.total), highlight: true }],
  };
}

export async function purchaseReturnSpec(s: SessionUser, id: string, size: "A4" | "A5"): Promise<PdfSpec> {
  need(s, "purchases.view"); need(s, "costs.view");
  const r = await db.query.purchaseReturns.findFirst({ where: and(eq(schema.purchaseReturns.id, id), eq(schema.purchaseReturns.organizationId, s.organizationId)) });
  if (!r) throw new NotFoundError();
  const p = (await db.query.purchases.findFirst({ where: eq(schema.purchases.id, r.purchaseId) }))!;
  const sup = (await db.query.suppliers.findFirst({ where: eq(schema.suppliers.id, r.supplierId) }))!;
  const lines = await db.execute<{ product: string; variant: string; batch_no: string; base_quantity: string; amount: string }>(sql`
    select pr.name product, v.name variant, b.batch_no, l.base_quantity, l.amount from purchase_return_lines l join product_variants v on v.id=l.variant_id join products pr on pr.id=v.product_id join batches b on b.id=l.batch_id where l.return_id=${id}`);
  return {
    title: "Purchase Return", number: r.number, date: formatDate(r.date), size,
    party: { label: "Supplier", name: sup.name, lines: [sup.code] },
    fields: [["Original purchase", p.number], ["Reason", r.reason], ["How it was settled", r.settlement === "refund" ? "Refund received" : "Adjusted against payable"]],
    columns: [{ key: "detail", label: "Detail", width: 46 }, { key: "batch", label: "Batch", width: 18 }, { key: "qty", label: "Qty", width: 14, align: "right" }, { key: "amount", label: "Amount", width: 22, align: "right" }],
    rows: lines.map((l) => ({ detail: `${l.product} — ${l.variant}`, batch: l.batch_no, qty: formatQty(l.base_quantity), amount: fm(l.amount) })),
    totals: [{ label: "SUPPLIER CREDIT", value: PKR(r.total), highlight: true }],
  };
}

export async function statementSpec(s: SessionUser, kind: "customer" | "supplier", id: string, from: string, to: string, size: "A4" | "A5"): Promise<PdfSpec> {
  need(s, kind === "customer" ? "customers.view" : "suppliers.view");
  const st = await partyStatement(s.organizationId, kind, id, from, to);
  return {
    title: kind === "customer" ? "Customer Statement" : "Supplier Statement", date: `${formatDate(from)} to ${formatDate(to)}`, size,
    party: { label: kind === "customer" ? "Customer" : "Supplier", name: st.party.name, lines: [[st.party.code, st.party.phone, st.party.city].filter(Boolean).join(" · ")] },
    columns: [{ key: "date", label: "Date", width: 12 }, { key: "ref", label: "Reference", width: 14 }, { key: "type", label: "Type", width: 13 }, { key: "narration", label: "Note", width: 25 }, { key: "debit", label: kind === "customer" ? "Bill (+)" : "Paid (-)", width: 12, align: "right" }, { key: "credit", label: kind === "customer" ? "Paid (-)" : "Purchase (+)", width: 12, align: "right" }, { key: "balance", label: "Balance", width: 14, align: "right" }],
    rows: [
      { date: formatDate(from), ref: "", type: "Old balance", narration: "Old balance", debit: "", credit: "", balance: fm(st.opening), __bold: "1" },
      ...st.lines.map((l) => ({ date: formatDate(l.date), ref: l.reference, type: l.type, narration: l.narration, debit: D(l.debit).gt(0) ? fm(l.debit) : "", credit: D(l.credit).gt(0) ? fm(l.credit) : "", balance: fm(l.balance) })),
    ],
    totals: [{ label: kind === "customer" ? "Total bills" : "Total paid", value: PKR(st.totalDebit) }, { label: kind === "customer" ? "Total paid" : "Total purchases", value: PKR(st.totalCredit) }, { label: `FINAL BALANCE (${st.closingLabel.toUpperCase()})`, value: PKR(st.closing), highlight: true }],
    notes: [kind === "customer" ? "Balance = money the customer still has to pay you. A minus (-) balance means he paid in advance." : "Balance = money you still have to pay this supplier. A minus (-) balance means you paid in advance."],
  };
}
