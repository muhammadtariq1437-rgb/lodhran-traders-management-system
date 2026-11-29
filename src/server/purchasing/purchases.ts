import { and, eq, sql, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { allocate, D, m, q, r, round2, round3, round4, sum } from "@/lib/money";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { assertCanWithdraw, getMoneyAccount, postJournal, reverseJournal, supplierBalance } from "../accounting/ledger";
import { factorFor, lockBatches, moveStock, variantWithUnits } from "../inventory/stock";
import { createExpenseTx } from "../finance/expenses";
import { todayPK } from "@/lib/dates";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const optDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("").transform(() => null));

export const purchaseSchema = z.object({
  idempotencyKey: z.string().max(80).optional(),
  supplierId: z.string().uuid("Select a supplier"),
  date: dateStr,
  supplierInvoiceNo: z.string().max(60).optional(),
  paymentType: z.enum(["cash", "credit", "partial"]),
  lines: z.array(z.object({
    variantId: z.string().uuid("Select a product"),
    unitId: z.string().uuid(),
    quantity: z.coerce.number().positive("Quantity must be positive"),
    rate: z.coerce.number().nonnegative("Rate cannot be negative"),
    discount: z.coerce.number().nonnegative().default(0),
    batchNo: z.string().trim().min(1, "Batch number is required").max(60),
    expiryDate: optDate,
    mfgDate: optDate,
    saleRate: z.coerce.number().nonnegative().optional().nullable(), // per base unit
  })).min(1, "Add at least one product"),
  invoiceDiscount: z.coerce.number().nonnegative().default(0),
  tax: z.coerce.number().nonnegative().default(0),
  freight: z.coerce.number().nonnegative().default(0),
  freightTreatment: z.enum(["capitalize", "expense"]).default("capitalize"),
  freightOnSupplierBill: z.boolean().default(false),
  freightAccountId: z.string().uuid().optional().nullable(),
  payment: z.object({
    amount: z.coerce.number().nonnegative(),
    moneyAccountId: z.string().uuid().optional().nullable(),
    method: z.string().default("cash"),
    reference: z.string().optional(),
  }).optional(),
  notes: z.string().max(1000).optional(),
});
export type PurchaseInput = z.input<typeof purchaseSchema>;

/** Pure calculation used by the server and by the form preview. */
export function computePurchase(input: {
  lines: { quantity: number; factor: number | string; rate: number; discount: number }[];
  invoiceDiscount: number; tax: number; freight: number; freightTreatment: "capitalize" | "expense"; freightOnSupplierBill: boolean;
}) {
  const lines = input.lines.map((l) => {
    const gross = round2(D(l.quantity).mul(l.rate));
    const discount = round2(l.discount);
    if (discount.gt(gross)) throw new AppError("Line discount cannot exceed the line amount.");
    const net = gross.minus(discount);
    return { gross, discount, net, baseQuantity: round3(D(l.quantity).mul(D(l.factor))) };
  });
  const subtotal = sum(lines.map((l) => l.net));
  const invoiceDiscount = round2(input.invoiceDiscount);
  if (invoiceDiscount.gt(subtotal)) throw new AppError("Invoice discount cannot exceed the subtotal.");
  const tax = round2(input.tax);
  const freight = round2(input.freight);
  const weights = lines.map((l) => l.net);
  const discAlloc = allocate(invoiceDiscount, weights);
  const taxAlloc = allocate(tax, weights);
  const freightAlloc = input.freightTreatment === "capitalize" ? allocate(freight, weights) : weights.map(() => D(0));
  const detailed = lines.map((l, i) => {
    const landed = l.net.minus(discAlloc[i]).plus(taxAlloc[i]).plus(freightAlloc[i]);
    const unitCost = l.baseQuantity.isZero() ? D(0) : round4(landed.div(l.baseQuantity));
    return { ...l, allocatedInvoiceDiscount: discAlloc[i], allocatedTax: taxAlloc[i], allocatedFreight: freightAlloc[i], landed, unitCost };
  });
  const supplierTotal = subtotal.minus(invoiceDiscount).plus(tax).plus(input.freightOnSupplierBill ? freight : 0);
  const inventoryValue = sum(detailed.map((l) => l.landed));
  return { lines: detailed, subtotal, lineDiscountTotal: sum(lines.map((l) => l.discount)), invoiceDiscount, tax, freight, supplierTotal, inventoryValue };
}

export async function postPurchase(ctx: Ctx, input: PurchaseInput, opts: { tx?: Tx; correctsId?: string; correctionReason?: string; isDemo?: boolean } = {}) {
  requirePerm(ctx, "purchases.create");
  const data = purchaseSchema.parse(input);
  const run = async (tx: Tx) => {
    if (data.idempotencyKey) {
      const existing = await tx.query.purchases.findFirst({ where: and(eq(schema.purchases.organizationId, ctx.organizationId), eq(schema.purchases.idempotencyKey, data.idempotencyKey)) });
      if (existing) return { id: existing.id, number: existing.number, duplicate: true };
    }
    const settings = await getSettings(tx, ctx.organizationId);
    const supplier = await tx.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, data.supplierId), eq(schema.suppliers.organizationId, ctx.organizationId)) });
    if (!supplier) throw new NotFoundError("Supplier not found.");
    if (supplier.status !== "active") throw new AppError("Supplier is inactive.");
    await tx.execute(sql`select id from suppliers where id = ${supplier.id} for update`);
    if (data.tax > 0 && !settings.tax.enabled) throw new AppError("Tax is disabled in settings.");

    const resolved = [];
    for (const l of data.lines) {
      const vu = await variantWithUnits(tx, ctx.organizationId, l.variantId);
      if (vu.variant.status !== "active" || vu.product.status !== "active") throw new AppError(`${vu.product.name} is inactive.`);
      const factor = factorFor(vu.units, vu.variant.baseUnitId, l.unitId, "purchase");
      if (l.expiryDate && l.expiryDate <= data.date) throw new AppError(`${vu.product.name} batch ${l.batchNo}: expiry date must be after the purchase date. Expired goods cannot be received as sellable stock.`);
      if (l.mfgDate && l.expiryDate && l.mfgDate >= l.expiryDate) throw new AppError(`${vu.product.name} batch ${l.batchNo}: manufacturing date must be before expiry.`);
      const unit = await tx.query.units.findFirst({ where: eq(schema.units.id, l.unitId) });
      const qtyBase = D(l.quantity).mul(factor);
      if (!unit?.allowsFraction && !D(l.quantity).isInteger() && l.unitId === vu.variant.baseUnitId) throw new AppError(`${unit?.name} quantities must be whole numbers.`);
      resolved.push({ ...l, factor, vu, unitName: unit?.name ?? "", qtyBase });
    }
    const calc = computePurchase({
      lines: resolved.map((l) => ({ quantity: l.quantity, factor: l.factor.toString(), rate: l.rate, discount: l.discount })),
      invoiceDiscount: data.invoiceDiscount, tax: data.tax, freight: data.freight, freightTreatment: data.freightTreatment, freightOnSupplierBill: data.freightOnSupplierBill,
    });

    const paid = round2(data.payment?.amount ?? 0);
    if (paid.gt(calc.supplierTotal)) throw new AppError("Payment cannot exceed the purchase total. Record an advance as a separate supplier payment.");
    if (data.paymentType === "cash" && !paid.eq(calc.supplierTotal)) throw new AppError("A cash purchase must be paid in full.");
    if (data.paymentType === "credit" && !paid.isZero()) throw new AppError("A credit purchase has no immediate payment. Choose 'partial' instead.");
    if (data.paymentType === "partial" && (paid.isZero() || paid.eq(calc.supplierTotal))) throw new AppError("A partial purchase needs a payment greater than zero and less than the total.");
    if (paid.gt(0) && !data.payment?.moneyAccountId) throw new AppError("Select the cash/bank account used for payment.");
    if (calc.freight.gt(0) && !data.freightOnSupplierBill && !data.freightAccountId) throw new AppError("Select the account used to pay freight/bilty, or mark it as included in the supplier bill.");

    const number = await nextNumber(tx, ctx.organizationId, "purchase", settings.documents.prefixes.purchase, settings.documents.numberPadding);
    const [purchase] = await tx.insert(schema.purchases).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, number, supplierId: supplier.id, date: data.date, supplierInvoiceNo: data.supplierInvoiceNo,
      paymentType: data.paymentType, subtotal: m(calc.subtotal), lineDiscountTotal: m(calc.lineDiscountTotal), invoiceDiscount: m(calc.invoiceDiscount), tax: m(calc.tax),
      freight: m(calc.freight), freightTreatment: data.freightTreatment, freightOnSupplierBill: data.freightOnSupplierBill, freightAccountId: data.freightAccountId ?? null,
      total: m(calc.supplierTotal), paid: m(paid), moneyAccountId: data.payment?.moneyAccountId ?? null, notes: data.notes,
      idempotencyKey: data.idempotencyKey ?? null, correctsId: opts.correctsId ?? null, correctionReason: opts.correctionReason ?? null,
      isDemo: !!opts.isDemo, createdBy: ctx.userId,
    }).returning();

    for (let i = 0; i < resolved.length; i++) {
      const l = resolved[i];
      const c = calc.lines[i];
      // Unique batch number per variant: if reused (e.g. a second delivery of the same batch at a different cost), suffix it.
      let batchNo = l.batchNo;
      for (let n = 2; ; n++) {
        const clash = await tx.query.batches.findFirst({ where: and(eq(schema.batches.organizationId, ctx.organizationId), eq(schema.batches.branchId, ctx.branchId), eq(schema.batches.variantId, l.variantId), eq(schema.batches.batchNo, batchNo)) });
        if (!clash) break;
        batchNo = `${l.batchNo}#${n}`;
      }
      const [line] = await tx.insert(schema.purchaseLines).values({
        purchaseId: purchase.id, lineNo: i + 1, variantId: l.variantId, batchNo, mfgDate: l.mfgDate ?? null, expiryDate: l.expiryDate ?? null,
        unitId: l.unitId, factor: l.factor.toString(), quantity: q(l.quantity), baseQuantity: q(c.baseQuantity), rate: r(l.rate), gross: m(c.gross),
        discount: m(c.discount), net: m(c.net), allocatedInvoiceDiscount: m(c.allocatedInvoiceDiscount), allocatedTax: m(c.allocatedTax),
        allocatedFreight: m(c.allocatedFreight), landedCost: m(c.landed), unitCost: r(c.unitCost), saleRate: l.saleRate != null ? r(l.saleRate) : null,
        snapshot: { product: l.vu.product.name, variant: l.vu.variant.name, sku: l.vu.variant.sku, unit: l.unitName },
      }).returning();
      const [batch] = await tx.insert(schema.batches).values({
        organizationId: ctx.organizationId, branchId: ctx.branchId, variantId: l.variantId, batchNo, supplierId: supplier.id, purchaseId: purchase.id,
        purchaseLineId: line.id, receivedDate: data.date, mfgDate: l.mfgDate ?? null, expiryDate: l.expiryDate ?? null, receivedQty: q(c.baseQuantity),
        availableQty: "0", unitCost: r(c.unitCost), saleRate: l.saleRate != null ? r(l.saleRate) : l.vu.variant.defaultSaleRate, isDemo: !!opts.isDemo,
      }).returning();
      await tx.update(schema.purchaseLines).set({ batchId: batch.id }).where(eq(schema.purchaseLines.id, line.id));
      await moveStock(tx, ctx, {
        variantId: l.variantId, batchId: batch.id, date: data.date, type: "purchase", quantity: c.baseQuantity, unitCost: r(c.unitCost),
        sourceType: "purchase", sourceId: purchase.id, sourceLineId: line.id,
      });
    }

    const jl: Parameters<typeof postJournal>[2]["lines"] = [
      { key: "INVENTORY", debit: calc.inventoryValue, memo: "Stock received" },
      { key: "AP", credit: calc.supplierTotal, partyType: "supplier", partyId: supplier.id, memo: `Purchase ${number}` },
    ];
    let freightExpenseId: string | null = null;
    if (calc.freight.gt(0)) {
      if (data.freightOnSupplierBill) {
        if (data.freightTreatment === "expense") {
          const cat = await freightCategory(tx, ctx.organizationId);
          jl.push({ accountId: cat.ledgerAccountId, debit: calc.freight, memo: "Freight/bilty expensed (on supplier bill)" });
        }
      } else if (data.freightTreatment === "capitalize") {
        const acc = await getMoneyAccount(tx, ctx.organizationId, data.freightAccountId!);
        await assertCanWithdraw(tx, ctx.organizationId, acc.id, calc.freight);
        jl.push({ accountId: acc.ledgerAccountId, credit: calc.freight, moneyAccountId: acc.id, memo: "Freight/bilty paid (capitalized)" });
      }
    }
    const journalEntryId = await postJournal(tx, ctx, { date: data.date, sourceType: "purchase", sourceId: purchase.id, memo: `Purchase ${number} — ${supplier.name}`, lines: jl });
    await tx.update(schema.purchases).set({ journalEntryId }).where(eq(schema.purchases.id, purchase.id));

    if (calc.freight.gt(0) && !data.freightOnSupplierBill && data.freightTreatment === "expense") {
      const cat = await freightCategory(tx, ctx.organizationId);
      const exp = await createExpenseTx(tx, ctx, {
        date: data.date, categoryId: cat.id, description: `Freight/bilty for purchase ${number}`, amount: Number(m(calc.freight)),
        moneyAccountId: data.freightAccountId!, method: "cash", payee: "Transporter",
      }, { purchaseId: purchase.id, isDemo: opts.isDemo });
      freightExpenseId = exp.id;
    }

    if (paid.gt(0)) {
      const acc = await getMoneyAccount(tx, ctx.organizationId, data.payment!.moneyAccountId!);
      await assertCanWithdraw(tx, ctx.organizationId, acc.id, paid);
      const payNo = await nextNumber(tx, ctx.organizationId, "payment", settings.documents.prefixes.payment, settings.documents.numberPadding);
      const [pay] = await tx.insert(schema.payments).values({
        organizationId: ctx.organizationId, branchId: ctx.branchId, number: payNo, kind: "supplier_payment", partyType: "supplier", partyId: supplier.id,
        date: data.date, amount: m(paid), method: data.payment!.method, moneyAccountId: acc.id, reference: data.payment!.reference,
        narration: `Payment against purchase ${number}`, sourceType: "purchase", sourceId: purchase.id, isDemo: !!opts.isDemo, createdBy: ctx.userId,
      }).returning();
      await tx.insert(schema.paymentAllocations).values({ paymentId: pay.id, documentType: "purchase", documentId: purchase.id, amount: m(paid) });
      const pj = await postJournal(tx, ctx, {
        date: data.date, sourceType: "payment", sourceId: pay.id, memo: `${payNo} paid to ${supplier.name}`,
        lines: [
          { key: "AP", debit: paid, partyType: "supplier", partyId: supplier.id },
          { accountId: acc.ledgerAccountId, credit: paid, moneyAccountId: acc.id },
        ],
      });
      await tx.update(schema.payments).set({ journalEntryId: pj }).where(eq(schema.payments.id, pay.id));
    }
    await audit(tx, ctx, { action: opts.correctsId ? "purchase_corrected_post" : "purchase_posted", entity: "purchase", entityId: purchase.id, reference: number, reason: opts.correctionReason, newValues: { total: m(calc.supplierTotal), paid: m(paid), lines: data.lines.length, freightExpenseId } });
    return { id: purchase.id, number, duplicate: false, total: m(calc.supplierTotal), inventoryValue: m(calc.inventoryValue) };
  };
  if (opts.tx) return run(opts.tx);
  try {
    return await db.transaction(run);
  } catch (e: unknown) {
    if (isUniqueViolation(e, "purchases_idem") && data.idempotencyKey) {
      const existing = await db.query.purchases.findFirst({ where: and(eq(schema.purchases.organizationId, ctx.organizationId), eq(schema.purchases.idempotencyKey, data.idempotencyKey)) });
      if (existing) return { id: existing.id, number: existing.number, duplicate: true };
    }
    throw e;
  }
}

export function isUniqueViolation(e: unknown, constraint?: string) {
  const err = e as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
  const code = err?.code ?? err?.cause?.code;
  const name = err?.constraint_name ?? err?.cause?.constraint_name;
  return code === "23505" && (!constraint || name === constraint);
}

async function freightCategory(tx: Tx, organizationId: string) {
  const cat = await tx.query.expenseCategories.findFirst({ where: and(eq(schema.expenseCategories.organizationId, organizationId), eq(schema.expenseCategories.isFreight, true)) });
  if (!cat) throw new AppError("No freight/bilty expense category configured.");
  return cat;
}

/** Outstanding amount of a purchase = total − allocated payments − returns adjusted against payable. */
export async function purchaseOutstanding(tx: Tx | typeof db, purchaseId: string) {
  const p = await tx.query.purchases.findFirst({ where: eq(schema.purchases.id, purchaseId) });
  if (!p) throw new NotFoundError();
  const [a] = await tx.execute<{ s: string }>(sql`select coalesce(sum(pa.amount),0) s from payment_allocations pa join payments p on p.id = pa.payment_id
    where pa.document_type='purchase' and pa.document_id=${purchaseId} and p.status='posted'`);
  const [ret] = await tx.execute<{ s: string }>(sql`select coalesce(sum(total),0) s from purchase_returns where purchase_id=${purchaseId} and status='posted' and settlement='adjust_payable'`);
  return D(p.total).minus(D(a.s)).minus(D(ret.s));
}

// ───────────────────────── Purchase returns ─────────────────────────
export const purchaseReturnSchema = z.object({
  purchaseId: z.string().uuid(),
  date: dateStr,
  reason: z.string().trim().min(3, "Reason is required"),
  settlement: z.enum(["adjust_payable", "refund"]),
  refundAccountId: z.string().uuid().optional().nullable(),
  refundMethod: z.string().default("cash"),
  lines: z.array(z.object({ purchaseLineId: z.string().uuid(), quantity: z.coerce.number().nonnegative() })).min(1),
});

export async function postPurchaseReturn(ctx: Ctx, input: z.input<typeof purchaseReturnSchema>) {
  requirePerm(ctx, "purchases.return");
  const data = purchaseReturnSchema.parse(input);
  const lines = data.lines.filter((l) => l.quantity > 0);
  if (!lines.length) throw new AppError("Enter a return quantity for at least one line.");
  return db.transaction(async (tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    await tx.execute(sql`select id from purchases where id = ${data.purchaseId} and organization_id = ${ctx.organizationId} for update`);
    const purchase = await tx.query.purchases.findFirst({ where: and(eq(schema.purchases.id, data.purchaseId), eq(schema.purchases.organizationId, ctx.organizationId)) });
    if (!purchase) throw new NotFoundError("Purchase not found.");
    if (purchase.status !== "posted") throw new AppError("Only posted purchases can be returned.");
    if (data.date < purchase.date) throw new AppError("Return date cannot be before the purchase date.");
    const pLines = await tx.select().from(schema.purchaseLines).where(eq(schema.purchaseLines.purchaseId, purchase.id));
    const batchMap = await lockBatches(tx, ctx.organizationId, pLines.filter((l) => lines.some((x) => x.purchaseLineId === l.id)).map((l) => l.batchId!));
    const prior = await tx.execute<{ purchase_line_id: string; s: string }>(sql`
      select prl.purchase_line_id, coalesce(sum(prl.base_quantity),0) s from purchase_return_lines prl
      join purchase_returns pr on pr.id = prl.return_id where pr.purchase_id = ${purchase.id} and pr.status = 'posted' group by prl.purchase_line_id`);
    const priorMap = new Map(prior.map((p) => [p.purchase_line_id, D(p.s)]));

    const number = await nextNumber(tx, ctx.organizationId, "purchase_return", settings.documents.prefixes.purchaseReturn, settings.documents.numberPadding);
    const [ret] = await tx.insert(schema.purchaseReturns).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, number, purchaseId: purchase.id, supplierId: purchase.supplierId, date: data.date,
      reason: data.reason, total: "0", settlement: data.settlement, createdBy: ctx.userId,
    }).returning();
    let total = D(0), invCredit = D(0);
    for (const l of lines) {
      const pl = pLines.find((x) => x.id === l.purchaseLineId);
      if (!pl) throw new AppError("Return line does not belong to this purchase.");
      const qty = round3(l.quantity); // base units
      const already = priorMap.get(pl.id) ?? D(0);
      if (qty.plus(already).gt(D(pl.baseQuantity))) throw new AppError(`Batch ${pl.batchNo}: cannot return more than purchased (${pl.baseQuantity}, already returned ${already}).`);
      const b = batchMap.get(pl.batchId!)!;
      if (b.status === "disposed" || b.status === "voided") throw new AppError(`Batch ${b.batchNo} is ${b.status}.`);
      if (qty.gt(D(b.availableQty))) throw new AppError(`Batch ${b.batchNo}: only ${b.availableQty} still in stock.`);
      const billedPerBase = D(pl.net).minus(pl.allocatedInvoiceDiscount).plus(pl.allocatedTax).div(D(pl.baseQuantity));
      const amount = round2(billedPerBase.mul(qty));
      const cost = round2(qty.mul(D(b.unitCost ?? pl.unitCost)));
      total = total.plus(amount);
      invCredit = invCredit.plus(cost);
      const [rl] = await tx.insert(schema.purchaseReturnLines).values({ returnId: ret.id, purchaseLineId: pl.id, batchId: b.id, variantId: pl.variantId, baseQuantity: q(qty), unitCost: b.unitCost ?? pl.unitCost, amount: m(amount) }).returning();
      await moveStock(tx, ctx, { variantId: pl.variantId, batchId: b.id, date: data.date, type: "purchase_return", quantity: qty.neg(), unitCost: b.unitCost ?? pl.unitCost, sourceType: "purchase_return", sourceId: ret.id, sourceLineId: rl.id, reason: data.reason });
    }
    const diff = invCredit.minus(total); // capitalized freight not recovered from supplier → loss
    const journalEntryId = await postJournal(tx, ctx, {
      date: data.date, sourceType: "purchase_return", sourceId: ret.id, memo: `${number} return to supplier against ${purchase.number}`,
      lines: [
        { key: "AP", debit: total, partyType: "supplier", partyId: purchase.supplierId },
        { key: "INVENTORY_LOSS", debit: diff },
        { key: "INVENTORY", credit: invCredit },
      ],
    });
    let refundAmount = D(0);
    let moneyAccountId: string | null = null;
    if (data.settlement === "refund") {
      if (!data.refundAccountId) throw new AppError("Select the account receiving the supplier refund.");
      const acc = await getMoneyAccount(tx, ctx.organizationId, data.refundAccountId);
      refundAmount = total;
      moneyAccountId = acc.id;
      const refNo = await nextNumber(tx, ctx.organizationId, "refund", settings.documents.prefixes.refund, settings.documents.numberPadding);
      const [pay] = await tx.insert(schema.payments).values({
        organizationId: ctx.organizationId, branchId: ctx.branchId, number: refNo, kind: "supplier_refund", partyType: "supplier", partyId: purchase.supplierId,
        date: data.date, amount: m(total), method: data.refundMethod, moneyAccountId: acc.id, narration: `Refund for return ${number}`,
        sourceType: "purchase_return", sourceId: ret.id, createdBy: ctx.userId,
      }).returning();
      const pj = await postJournal(tx, ctx, {
        date: data.date, sourceType: "payment", sourceId: pay.id, memo: `${refNo} refund received from supplier`,
        lines: [{ accountId: acc.ledgerAccountId, debit: total, moneyAccountId: acc.id }, { key: "AP", credit: total, partyType: "supplier", partyId: purchase.supplierId }],
      });
      await tx.update(schema.payments).set({ journalEntryId: pj }).where(eq(schema.payments.id, pay.id));
    }
    await tx.update(schema.purchaseReturns).set({ total: m(total), journalEntryId, refundAmount: m(refundAmount), moneyAccountId }).where(eq(schema.purchaseReturns.id, ret.id));
    await audit(tx, ctx, { action: "purchase_return_posted", entity: "purchase_return", entityId: ret.id, reference: number, reason: data.reason, newValues: { total: m(total), settlement: data.settlement } });
    return { id: ret.id, number, total: m(total) };
  });
}

// ───────────────────────── Void / correction ─────────────────────────
export async function purchaseVoidImpact(tx: Tx | typeof db, ctx: Ctx, purchaseId: string) {
  const p = await tx.query.purchases.findFirst({ where: and(eq(schema.purchases.id, purchaseId), eq(schema.purchases.organizationId, ctx.organizationId)) });
  if (!p) throw new NotFoundError();
  const blockers: string[] = [];
  if (p.status !== "posted") blockers.push(`Purchase is ${p.status}.`);
  const lines = await tx.select().from(schema.purchaseLines).where(eq(schema.purchaseLines.purchaseId, purchaseId));
  const batchIds = lines.map((l) => l.batchId!).filter(Boolean);
  const bs = batchIds.length ? await tx.select().from(schema.batches).where(inArray(schema.batches.id, batchIds)) : [];
  for (const b of bs) {
    if (!D(b.availableQty).eq(D(b.receivedQty)) || b.status !== "active") blockers.push(`Batch ${b.batchNo} has been sold, returned, adjusted or quarantined (available ${b.availableQty} of ${b.receivedQty}). Reverse those transactions or reconcile first.`);
  }
  const rets = await tx.select().from(schema.purchaseReturns).where(and(eq(schema.purchaseReturns.purchaseId, purchaseId), eq(schema.purchaseReturns.status, "posted")));
  if (rets.length) blockers.push("Purchase has posted returns.");
  const otherAllocs = await tx.execute<{ number: string }>(sql`select p.number from payment_allocations pa join payments p on p.id = pa.payment_id
    where pa.document_type='purchase' and pa.document_id=${purchaseId} and p.status='posted' and (p.source_id is distinct from ${purchaseId})`);
  for (const a of otherAllocs) blockers.push(`Payment ${a.number} is allocated to this purchase. Void that payment first.`);
  const supplierBal = await supplierBalance(tx as Tx, ctx.organizationId, p.supplierId);
  return {
    purchase: p, blockers,
    impact: { supplierPayableReducedBy: m(D(p.total).minus(p.paid)), stockRemoved: bs.map((b) => ({ batch: b.batchNo, qty: b.receivedQty })), immediatePaymentReversed: p.paid, currentSupplierBalance: m(supplierBal) },
  };
}

export async function voidPurchase(ctx: Ctx, purchaseId: string, reason: string, txArg?: Tx) {
  requirePerm(ctx, "purchases.correct");
  if (!reason || reason.trim().length < 3) throw new AppError("A reason is required.");
  const run = async (tx: Tx) => {
    await tx.execute(sql`select id from purchases where id = ${purchaseId} and organization_id = ${ctx.organizationId} for update`);
    const lines = await tx.select().from(schema.purchaseLines).where(eq(schema.purchaseLines.purchaseId, purchaseId));
    await lockBatches(tx, ctx.organizationId, lines.map((l) => l.batchId!).filter(Boolean));
    const { purchase, blockers, impact } = await purchaseVoidImpact(tx, ctx, purchaseId);
    if (blockers.length) throw new AppError(blockers.join(" "), "BLOCKED");
    const date = todayPK() > purchase.date ? todayPK() : purchase.date;
    for (const l of lines) {
      await moveStock(tx, ctx, { variantId: l.variantId, batchId: l.batchId, date, type: "reversal", quantity: D(l.baseQuantity).neg(), unitCost: l.unitCost, sourceType: "purchase_void", sourceId: purchaseId, sourceLineId: l.id, reason });
      await tx.update(schema.batches).set({ status: "voided" }).where(eq(schema.batches.id, l.batchId!));
    }
    await reverseJournal(tx, ctx, purchase.journalEntryId, date, `Void ${purchase.number}: ${reason}`);
    const pays = await tx.select().from(schema.payments).where(and(eq(schema.payments.sourceType, "purchase"), eq(schema.payments.sourceId, purchaseId), eq(schema.payments.status, "posted")));
    for (const p of pays) {
      await reverseJournal(tx, ctx, p.journalEntryId, date, `Void ${p.number} with ${purchase.number}`);
      await tx.update(schema.payments).set({ status: "voided" }).where(eq(schema.payments.id, p.id));
    }
    const exps = await tx.select().from(schema.expenses).where(and(eq(schema.expenses.purchaseId, purchaseId), ne(schema.expenses.status, "voided")));
    for (const e of exps) {
      await reverseJournal(tx, ctx, e.journalEntryId, date, `Void ${e.number} with ${purchase.number}`);
      await tx.update(schema.expenses).set({ status: "voided" }).where(eq(schema.expenses.id, e.id));
    }
    await tx.update(schema.purchases).set({ status: "voided", correctionReason: reason }).where(eq(schema.purchases.id, purchaseId));
    await tx.insert(schema.documentRevisions).values({ organizationId: ctx.organizationId, documentType: "purchase", originalId: purchaseId, action: "void", reason, impact, createdBy: ctx.userId });
    await audit(tx, ctx, { action: "purchase_voided", entity: "purchase", entityId: purchaseId, reference: purchase.number, reason, oldValues: { status: "posted", total: purchase.total }, newValues: { status: "voided" } });
    return { id: purchaseId };
  };
  return txArg ? run(txArg) : db.transaction(run);
}

/** Correction = void the original and post the corrected purchase in one atomic transaction. */
export async function correctPurchase(ctx: Ctx, originalId: string, reason: string, input: PurchaseInput) {
  requirePerm(ctx, "purchases.correct", "purchases.create");
  return db.transaction(async (tx) => {
    await voidPurchase(ctx, originalId, reason, tx);
    const res = await postPurchase(ctx, { ...input, idempotencyKey: undefined }, { tx, correctsId: originalId, correctionReason: reason });
    await tx.update(schema.purchases).set({ status: "corrected" }).where(eq(schema.purchases.id, originalId));
    await tx.update(schema.documentRevisions).set({ action: "correct", replacementId: res.id }).where(and(eq(schema.documentRevisions.originalId, originalId), eq(schema.documentRevisions.documentType, "purchase")));
    return res;
  });
}
