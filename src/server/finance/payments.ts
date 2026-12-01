import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { D, m, round2, sum } from "@/lib/money";
import { todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { assertCanWithdraw, getMoneyAccount, postJournal, reverseJournal } from "../accounting/ledger";
import { saleOutstanding } from "../sales/sales";
import { purchaseOutstanding, isUniqueViolation } from "../purchasing/purchases";

export const paymentSchema = z.object({
  idempotencyKey: z.string().max(80).optional(),
  kind: z.enum(["receipt", "supplier_payment"]),
  partyId: z.string().uuid("Select a party"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  method: z.string().min(1),
  moneyAccountId: z.string().uuid("Select an account"),
  reference: z.string().max(100).optional().nullable(),
  narration: z.string().max(500).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  /** Optional allocations to specific invoices. Any unallocated remainder reduces the general balance / creates an advance. */
  allocations: z.array(z.object({ documentId: z.string().uuid(), amount: z.coerce.number().positive() })).default([]),
});
export type PaymentInput = z.input<typeof paymentSchema>;

/**
 * Customer receipts: Dr Cash/Bank, Cr AR (party). Supplier payments: Dr AP (party), Cr Cash/Bank.
 * Receipts are never revenue and supplier payments are never expenses.
 */
export async function postPayment(ctx: Ctx, input: PaymentInput, opts: { tx?: Tx; isDemo?: boolean } = {}) {
  const data = paymentSchema.parse(input);
  requirePerm(ctx, data.kind === "receipt" ? "payments.receive" : "payments.pay");
  const run = async (tx: Tx) => {
    if (data.idempotencyKey) {
      const ex = await tx.query.payments.findFirst({ where: and(eq(schema.payments.organizationId, ctx.organizationId), eq(schema.payments.idempotencyKey, data.idempotencyKey)) });
      if (ex) return { id: ex.id, number: ex.number, duplicate: true };
    }
    const settings = await getSettings(tx, ctx.organizationId);
    const isReceipt = data.kind === "receipt";
    const partyType = isReceipt ? "customer" : "supplier";
    const table = isReceipt ? "customers" : "suppliers";
    const locked = await tx.execute<{ id: string; name: string; status: string }>(sql`select id, name, status from ${sql.raw(table)} where id = ${data.partyId} and organization_id = ${ctx.organizationId} for update`);
    const party = locked[0];
    if (!party) throw new NotFoundError(`${isReceipt ? "Customer" : "Supplier"} not found.`);
    const acc = await getMoneyAccount(tx, ctx.organizationId, data.moneyAccountId);
    const amount = round2(data.amount);
    if (!isReceipt) await assertCanWithdraw(tx, ctx.organizationId, acc.id, amount);

    const allocTotal = sum(data.allocations.map((a) => a.amount));
    if (round2(allocTotal).gt(amount)) throw new AppError("The amounts for bills are more than the payment.");
    const docType = isReceipt ? "sale" : "purchase";
    for (const a of data.allocations) {
      const doc = isReceipt
        ? await tx.query.sales.findFirst({ where: and(eq(schema.sales.id, a.documentId), eq(schema.sales.organizationId, ctx.organizationId)) })
        : await tx.query.purchases.findFirst({ where: and(eq(schema.purchases.id, a.documentId), eq(schema.purchases.organizationId, ctx.organizationId)) });
      if (!doc) throw new AppError("Bill not found.");
      const docParty = isReceipt ? (doc as { customerId: string }).customerId : (doc as { supplierId: string }).supplierId;
      if (docParty !== party.id) throw new AppError(`Bill ${doc.number} belongs to someone else.`);
      if (doc.status !== "posted") throw new AppError(`Bill ${doc.number} is ${doc.status === "voided" ? "cancelled" : doc.status}.`);
      await tx.execute(sql`select id from ${sql.raw(isReceipt ? "sales" : "purchases")} where id = ${doc.id} for update`);
      const outstanding = isReceipt ? await saleOutstanding(tx, doc.id) : await purchaseOutstanding(tx, doc.id);
      if (round2(a.amount).gt(outstanding)) throw new AppError(`Rs ${m(a.amount)} is more than the Rs ${m(outstanding)} left to pay on ${doc.number}.`);
    }

    const prefix = isReceipt ? settings.documents.prefixes.receipt : settings.documents.prefixes.payment;
    const number = await nextNumber(tx, ctx.organizationId, isReceipt ? "receipt" : "payment", prefix, settings.documents.numberPadding);
    const [pay] = await tx.insert(schema.payments).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, number, kind: data.kind, partyType, partyId: party.id, date: data.date, amount: m(amount),
      method: data.method, moneyAccountId: acc.id, reference: data.reference, narration: data.narration, notes: data.notes,
      idempotencyKey: data.idempotencyKey ?? null, isDemo: !!opts.isDemo, createdBy: ctx.userId,
    }).returning();
    for (const a of data.allocations) {
      await tx.insert(schema.paymentAllocations).values({ paymentId: pay.id, documentType: docType, documentId: a.documentId, amount: m(a.amount) });
    }
    const je = await postJournal(tx, ctx, {
      date: data.date, sourceType: "payment", sourceId: pay.id, memo: `${number} ${isReceipt ? "received from" : "paid to"} ${party.name}`,
      lines: isReceipt
        ? [{ accountId: acc.ledgerAccountId, debit: amount, moneyAccountId: acc.id }, { key: "AR", credit: amount, partyType: "customer", partyId: party.id }]
        : [{ key: "AP", debit: amount, partyType: "supplier", partyId: party.id }, { accountId: acc.ledgerAccountId, credit: amount, moneyAccountId: acc.id }],
    });
    await tx.update(schema.payments).set({ journalEntryId: je }).where(eq(schema.payments.id, pay.id));
    await audit(tx, ctx, { action: `${data.kind}_posted`, entity: "payment", entityId: pay.id, reference: number, newValues: { amount: m(amount), party: party.name, allocated: m(allocTotal) } });
    return { id: pay.id, number, duplicate: false, unallocated: m(amount.minus(allocTotal)) };
  };
  if (opts.tx) return run(opts.tx);
  try { return await db.transaction(run); } catch (e) {
    if (isUniqueViolation(e, "payments_idem") && data.idempotencyKey) {
      const ex = await db.query.payments.findFirst({ where: and(eq(schema.payments.organizationId, ctx.organizationId), eq(schema.payments.idempotencyKey, data.idempotencyKey)) });
      if (ex) return { id: ex.id, number: ex.number, duplicate: true };
    }
    throw e;
  }
}

export async function voidPayment(ctx: Ctx, paymentId: string, reason: string) {
  requirePerm(ctx, "payments.correct");
  if (!reason || reason.trim().length < 3) throw new AppError("A reason is required.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from payments where id = ${paymentId} and organization_id = ${ctx.organizationId} for update`);
    const p = await tx.query.payments.findFirst({ where: and(eq(schema.payments.id, paymentId), eq(schema.payments.organizationId, ctx.organizationId)) });
    if (!p) throw new NotFoundError();
    if (p.status !== "posted") throw new AppError(`Payment is already ${p.status}.`);
    if (p.sourceType) throw new AppError(`This payment was recorded as part of a ${p.sourceType.replace("_", " ")}. Correct that document instead.`);
    if (p.kind === "receipt") {
      // A customer receipt reversal takes money out of the account again.
      await assertCanWithdraw(tx, ctx.organizationId, p.moneyAccountId, p.amount);
    }
    const date = todayPK() > p.date ? todayPK() : p.date;
    await reverseJournal(tx, ctx, p.journalEntryId, date, `Void ${p.number}: ${reason}`);
    await tx.update(schema.payments).set({ status: "voided", notes: `${p.notes ?? ""}\nVoided: ${reason}`.trim() }).where(eq(schema.payments.id, paymentId));
    await tx.insert(schema.documentRevisions).values({ organizationId: ctx.organizationId, documentType: "payment", originalId: paymentId, action: "void", reason, impact: { amount: p.amount }, createdBy: ctx.userId });
    await audit(tx, ctx, { action: "payment_voided", entity: "payment", entityId: paymentId, reference: p.number, reason, oldValues: { status: "posted", amount: p.amount } });
    return { id: paymentId };
  });
}

/** Open invoices for a party with outstanding amounts (oldest first), for allocation pickers and aging. */
export async function openDocuments(tx: Tx | typeof db, organizationId: string, kind: "sale" | "purchase", partyId: string) {
  const rows = kind === "sale"
    ? await tx.execute<{ id: string; number: string; date: string; total: string; allocated: string; returned: string }>(sql`
        select s.id, s.number, s.date, s.total,
          coalesce((select sum(pa.amount) from payment_allocations pa join payments p on p.id=pa.payment_id where pa.document_type='sale' and pa.document_id=s.id and p.status='posted'),0) allocated,
          coalesce((select sum(r.total) from sale_returns r where r.sale_id=s.id and r.status='posted' and r.settlement='adjust_balance'),0) returned
        from sales s where s.organization_id=${organizationId} and s.customer_id=${partyId} and s.status='posted' order by s.date, s.number`)
    : await tx.execute<{ id: string; number: string; date: string; total: string; allocated: string; returned: string }>(sql`
        select s.id, s.number, s.date, s.total,
          coalesce((select sum(pa.amount) from payment_allocations pa join payments p on p.id=pa.payment_id where pa.document_type='purchase' and pa.document_id=s.id and p.status='posted'),0) allocated,
          coalesce((select sum(r.total) from purchase_returns r where r.purchase_id=s.id and r.status='posted' and r.settlement='adjust_payable'),0) returned
        from purchases s where s.organization_id=${organizationId} and s.supplier_id=${partyId} and s.status='posted' order by s.date, s.number`);
  return rows.map((r) => ({ ...r, outstanding: m(D(r.total).minus(r.allocated).minus(r.returned)) })).filter((r) => D(r.outstanding).gt(0));
}
