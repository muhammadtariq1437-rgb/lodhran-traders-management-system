import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { allocate, D, m, q, r, round2, round3, sum } from "@/lib/money";
import { todayPK } from "@/lib/dates";
import { type Ctx, has, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { customerBalance, getMoneyAccount, postJournal, reverseJournal } from "../accounting/ledger";
import { factorFor, isExpired, lockBatches, moveStock, variantWithUnits } from "../inventory/stock";
import { isUniqueViolation } from "../purchasing/purchases";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");

export const saleSchema = z.object({
  idempotencyKey: z.string().max(80).optional(),
  customerId: z.string().uuid("Select a customer"),
  date: dateStr,
  saleType: z.enum(["cash", "credit", "partial"]),
  lines: z.array(z.object({
    variantId: z.string().uuid("Select a product"),
    unitId: z.string().uuid(),
    quantity: z.coerce.number().positive("Quantity must be positive"),
    rate: z.coerce.number().nonnegative("Rate cannot be negative"),
    priceOverrideReason: z.string().max(300).optional().nullable(),
    discount: z.coerce.number().nonnegative().default(0),
    /** Manually selected batches. Quantities are in the LINE unit and must add up to the line quantity. */
    allocations: z.array(z.object({
      batchId: z.string().uuid().nullable(), // null = authorized oversale with no batch (cost unknown → provisional)
      quantity: z.coerce.number().positive(),
    })).min(1, "Select at least one batch for every line"),
  })).min(1, "Add at least one product"),
  invoiceDiscount: z.coerce.number().nonnegative().default(0),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  payment: z.object({
    amount: z.coerce.number().nonnegative(),
    moneyAccountId: z.string().uuid().optional().nullable(),
    method: z.string().default("cash"),
    reference: z.string().max(100).optional(),
  }).optional(),
  stockOverrideReason: z.string().max(300).optional().nullable(),
  receivedFrom: z.string().max(120).optional().nullable(),
  narration: z.string().max(500).optional().nullable(),
});
export type SaleInput = z.input<typeof saleSchema>;

export { computeSale } from "@/lib/invoice-math";
import { computeSale } from "@/lib/invoice-math";

/** Pricing priority: customer-specific rate → default variant rate (per base unit × factor). */
export async function resolvePrice(tx: Tx | typeof db, organizationId: string, customerId: string, variantId: string, unitId: string, factor: string | number) {
  const cp = await tx.query.customerPrices.findFirst({
    where: and(eq(schema.customerPrices.organizationId, organizationId), eq(schema.customerPrices.customerId, customerId), eq(schema.customerPrices.variantId, variantId), eq(schema.customerPrices.unitId, unitId)),
  });
  if (cp) return { rate: D(cp.rate), source: "customer" as const };
  const v = await tx.query.productVariants.findFirst({ where: eq(schema.productVariants.id, variantId) });
  if (v?.defaultSaleRate != null) return { rate: round2(D(v.defaultSaleRate).mul(D(factor))), source: "default" as const };
  return { rate: null, source: "none" as const };
}

export async function postSale(ctx: Ctx, input: SaleInput, opts: { tx?: Tx; correctsId?: string; correctionReason?: string; isDemo?: boolean } = {}) {
  requirePerm(ctx, "sales.create");
  const data = saleSchema.parse(input);
  const run = async (tx: Tx) => {
    if (data.idempotencyKey) {
      const existing = await tx.query.sales.findFirst({ where: and(eq(schema.sales.organizationId, ctx.organizationId), eq(schema.sales.idempotencyKey, data.idempotencyKey)) });
      if (existing) return { id: existing.id, number: existing.number, duplicate: true as const };
    }
    const settings = await getSettings(tx, ctx.organizationId);
    // Lock the customer row: serialises balance snapshots for concurrent invoices to the same party.
    const locked = await tx.execute<{ id: string }>(sql`select id from customers where id = ${data.customerId} and organization_id = ${ctx.organizationId} for update`);
    if (!locked[0]) throw new NotFoundError("Customer not found.");
    const customer = (await tx.query.customers.findFirst({ where: eq(schema.customers.id, data.customerId) }))!;
    if (customer.status !== "active") throw new AppError("Customer is inactive.");
    if (data.taxPercent > 0 && !settings.tax.enabled) throw new AppError("Tax is disabled in settings.");

    // Resolve units, prices and batches.
    const allBatchIds = data.lines.flatMap((l) => l.allocations.map((a) => a.batchId)).filter((x): x is string => !!x);
    const batchMap = await lockBatches(tx, ctx.organizationId, allBatchIds);
    const usedInThisSale = new Map<string, ReturnType<typeof D>>();
    let stockOverride = false;
    const resolved = [];
    for (const [idx, l] of data.lines.entries()) {
      const vu = await variantWithUnits(tx, ctx.organizationId, l.variantId);
      const label = `Line ${idx + 1} (${vu.product.name})`;
      if (vu.variant.status !== "active" || vu.product.status !== "active") throw new AppError(`${label}: product is inactive.`);
      const factor = factorFor(vu.units, vu.variant.baseUnitId, l.unitId, "sale");
      const unit = await tx.query.units.findFirst({ where: eq(schema.units.id, l.unitId) });
      if (!unit?.allowsFraction && !D(l.quantity).isInteger()) throw new AppError(`${label}: ${unit?.name} quantities must be whole numbers.`);
      const allocSum = sum(l.allocations.map((a) => a.quantity));
      if (!round3(allocSum).eq(round3(l.quantity))) throw new AppError(`${label}: batch quantities (${allocSum}) must add up to the line quantity (${l.quantity}).`);

      // Pricing
      const price = await resolvePrice(tx, ctx.organizationId, customer.id, l.variantId, l.unitId, factor.toString());
      let priceSource: "customer" | "default" | "override" = price.source === "none" ? "override" : price.source;
      if (price.rate === null || !round2(l.rate).eq(round2(price.rate))) {
        priceSource = "override";
        if (!has(ctx, "sales.price_override")) throw new AppError(`${label}: you are not allowed to change the price (standard rate ${price.rate ? m(price.rate) : "not set"}).`, "FORBIDDEN");
        if (!l.priceOverrideReason || l.priceOverrideReason.trim().length < 3) throw new AppError(`${label}: a reason is required for the price override.`);
      }
      if (vu.variant.minimumSaleRate && D(l.rate).lt(D(vu.variant.minimumSaleRate).mul(factor)) && !has(ctx, "sales.price_override")) {
        throw new AppError(`${label}: rate is below the minimum sale rate.`);
      }

      const allocs = [];
      for (const a of l.allocations) {
        const baseQty = round3(D(a.quantity).mul(factor));
        if (a.batchId === null) {
          if (!has(ctx, "sales.stock_override")) throw new AppError(`${label}: insufficient stock. Selling without stock requires the stock-override permission.`, "FORBIDDEN");
          stockOverride = true;
          allocs.push({ batch: null, baseQty, override: true });
          continue;
        }
        const b = batchMap.get(a.batchId)!;
        if (b.variantId !== l.variantId) throw new AppError(`${label}: batch ${b.batchNo} belongs to a different product.`);
        if (b.branchId !== ctx.branchId) throw new AppError(`${label}: batch ${b.batchNo} is in another branch.`);
        // Expiry safety cannot be bypassed by any override.
        if (isExpired(b, data.date)) throw new AppError(`${label}: batch ${b.batchNo} expired on ${b.expiryDate}. Expired medicines cannot be sold.`, "EXPIRED");
        if (b.status !== "active") throw new AppError(`${label}: batch ${b.batchNo} is ${b.status} and cannot be sold.`);
        const already = usedInThisSale.get(b.id) ?? D(0);
        const available = D(b.availableQty).minus(already);
        let override = false;
        if (baseQty.gt(available)) {
          if (!has(ctx, "sales.stock_override")) throw new AppError(`${label}: batch ${b.batchNo} has only ${available.toString()} available.`, "INSUFFICIENT_STOCK");
          override = true;
          stockOverride = true;
        }
        usedInThisSale.set(b.id, already.plus(baseQty));
        allocs.push({ batch: b, baseQty, override, shortBy: override ? baseQty.minus(available.gt(0) ? available : D(0)) : D(0) });
      }
      resolved.push({ ...l, vu, factor, unitName: unit?.name ?? "", priceSource, allocs, standardRate: price.rate });
    }
    if (stockOverride && (!data.stockOverrideReason || data.stockOverrideReason.trim().length < 3)) throw new AppError("A reason is required to sell beyond available stock.");

    const previousBalance = await customerBalance(tx, ctx.organizationId, customer.id);
    const calc = computeSale({
      lines: data.lines.map((l) => ({ quantity: l.quantity, rate: l.rate, discount: l.discount })),
      invoiceDiscount: data.invoiceDiscount, taxPercent: data.taxPercent, paid: data.payment?.amount ?? 0, previousBalance: previousBalance.toString(),
    });
    if (calc.paid.gt(calc.total)) throw new AppError("Payment received is more than the invoice total. Record the extra as a separate advance receipt.");
    if (data.saleType === "cash" && !calc.paid.eq(calc.total)) throw new AppError("A cash sale must be paid in full.");
    if (data.saleType === "credit" && !calc.paid.isZero()) throw new AppError("A credit sale has no immediate payment. Choose 'partial' instead.");
    if (data.saleType === "partial" && (calc.paid.isZero() || calc.paid.eq(calc.total))) throw new AppError("A partial sale needs a payment greater than zero and less than the total.");
    if (customer.isWalkIn && !calc.paid.eq(calc.total)) throw new AppError("Walk-in customers must pay in full. Select or create an identified customer for credit.");
    if (calc.paid.gt(0) && !data.payment?.moneyAccountId) throw new AppError("Select the cash/bank account that received the payment.");
    if (calc.total.lte(0) && calc.lines.length) {
      // zero-value invoices are allowed only if every line is a zero-rate override (e.g. free samples)
    }

    const number = await nextNumber(tx, ctx.organizationId, "sale", settings.documents.prefixes.sale, settings.documents.numberPadding);
    const [sale] = await tx.insert(schema.sales).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, number, customerId: customer.id, date: data.date, saleType: data.saleType,
      subtotal: m(calc.subtotal), grossTotal: m(calc.grossTotal), lineDiscountTotal: m(calc.lineDiscountTotal), invoiceDiscount: m(calc.invoiceDiscount),
      tax: m(calc.tax), total: m(calc.total), paid: m(calc.paid), previousBalance: m(calc.previousBalance), invoiceBalance: m(calc.invoiceBalance),
      grandBalance: m(calc.grandBalance), moneyAccountId: data.payment?.moneyAccountId ?? null, paymentMethod: calc.paid.gt(0) ? data.payment?.method : null,
      receivedFrom: data.receivedFrom, narration: data.narration, idempotencyKey: data.idempotencyKey ?? null, hasStockOverride: stockOverride,
      correctsId: opts.correctsId ?? null, correctionReason: opts.correctionReason ?? null, isDemo: !!opts.isDemo, createdBy: ctx.userId,
    }).returning();

    let cogsTotal = D(0);
    let provisional = false;
    const snapLines = [];
    for (const [i, l] of resolved.entries()) {
      const c = calc.lines[i];
      const [line] = await tx.insert(schema.saleLines).values({
        saleId: sale.id, lineNo: i + 1, variantId: l.variantId, unitId: l.unitId, factor: l.factor.toString(), quantity: q(l.quantity),
        baseQuantity: q(D(l.quantity).mul(l.factor)), rate: r(l.rate), priceSource: l.priceSource, priceOverrideReason: l.priceSource === "override" ? l.priceOverrideReason : null,
        gross: m(c.gross), discount: m(c.discount), net: m(c.net), allocatedInvoiceDiscount: m(c.allocatedInvoiceDiscount), tax: m(c.tax),
      }).returning();
      let lineCogs = D(0);
      let lineProv = false;
      const batchNos: string[] = [];
      for (const a of l.allocs) {
        const unitCost = a.batch ? a.batch.unitCost : null;
        const prov = unitCost === null || (a.batch?.costProvisional ?? false);
        const cost = unitCost === null ? D(0) : round2(a.baseQty.mul(D(unitCost)));
        lineCogs = lineCogs.plus(cost);
        lineProv = lineProv || prov;
        const [alloc] = await tx.insert(schema.saleAllocations).values({
          saleLineId: line.id, batchId: a.batch?.id ?? null, baseQuantity: q(a.baseQty), unitCost, cost: m(cost), costProvisional: prov, isOverride: a.override,
        }).returning();
        if (a.batch) batchNos.push(a.batch.batchNo);
        await moveStock(tx, ctx, {
          variantId: l.variantId, batchId: a.batch?.id ?? null, date: data.date, type: "sale", quantity: a.baseQty.neg(), unitCost, costProvisional: prov,
          sourceType: "sale", sourceId: sale.id, sourceLineId: line.id, reason: a.override ? data.stockOverrideReason : null,
        });
        if (a.override) {
          await tx.insert(schema.stockExceptions).values({
            organizationId: ctx.organizationId, branchId: ctx.branchId, variantId: l.variantId, batchId: a.batch?.id ?? null, saleId: sale.id, saleLineId: line.id,
            allocationId: alloc.id, quantity: q(a.batch ? (a as { shortBy: ReturnType<typeof D> }).shortBy : a.baseQty), unitCost, reason: data.stockOverrideReason!, approvedBy: ctx.userId,
          });
        }
      }
      cogsTotal = cogsTotal.plus(lineCogs);
      provisional = provisional || lineProv;
      await tx.update(schema.saleLines).set({ cogs: m(lineCogs), costProvisional: lineProv, snapshot: { product: l.vu.product.name, variant: l.vu.variant.name, sku: l.vu.variant.sku, unit: l.unitName, batches: batchNos, standardRate: l.standardRate ? m(l.standardRate) : null } }).where(eq(schema.saleLines.id, line.id));
      snapLines.push({ product: l.vu.product.name, variant: l.vu.variant.name, batches: batchNos, unit: l.unitName, quantity: q(l.quantity), rate: r(l.rate), discount: m(c.discount), amount: m(c.net) });
    }

    // Revenue journal (+ COGS). Revenue is recognised at gross; discounts in a contra account; tax as a liability.
    const discounts = calc.lineDiscountTotal.plus(calc.invoiceDiscount);
    const je = await postJournal(tx, ctx, {
      date: data.date, sourceType: "sale", sourceId: sale.id, memo: `Sale ${number} — ${customer.name}`,
      lines: [
        { key: "AR", debit: calc.total, partyType: "customer", partyId: customer.id, memo: `Invoice ${number}` },
        { key: "SALES_DISCOUNTS", debit: discounts },
        { key: "SALES", credit: calc.grossTotal },
        { key: "TAX_PAYABLE", credit: calc.tax },
        { key: "COGS", debit: cogsTotal },
        { key: "INVENTORY", credit: cogsTotal },
      ],
    });

    let paymentNumber: string | null = null;
    if (calc.paid.gt(0)) {
      const acc = await getMoneyAccount(tx, ctx.organizationId, data.payment!.moneyAccountId!);
      paymentNumber = await nextNumber(tx, ctx.organizationId, "receipt", settings.documents.prefixes.receipt, settings.documents.numberPadding);
      const [pay] = await tx.insert(schema.payments).values({
        organizationId: ctx.organizationId, branchId: ctx.branchId, number: paymentNumber, kind: "receipt", partyType: "customer", partyId: customer.id,
        date: data.date, amount: m(calc.paid), method: data.payment!.method, moneyAccountId: acc.id, reference: data.payment!.reference,
        narration: data.receivedFrom ? `Received from ${data.receivedFrom} against ${number}` : `Received against ${number}`,
        sourceType: "sale", sourceId: sale.id, isDemo: !!opts.isDemo, createdBy: ctx.userId,
      }).returning();
      await tx.insert(schema.paymentAllocations).values({ paymentId: pay.id, documentType: "sale", documentId: sale.id, amount: m(calc.paid) });
      const pj = await postJournal(tx, ctx, {
        date: data.date, sourceType: "payment", sourceId: pay.id, memo: `${paymentNumber} received from ${customer.name}`,
        lines: [{ accountId: acc.ledgerAccountId, debit: calc.paid, moneyAccountId: acc.id }, { key: "AR", credit: calc.paid, partyType: "customer", partyId: customer.id }],
      });
      await tx.update(schema.payments).set({ journalEntryId: pj }).where(eq(schema.payments.id, pay.id));
    }

    const snapshot = {
      business: settings.business,
      customer: { code: customer.code, name: customer.name, farmName: customer.farmName, phone: customer.phone, address: customer.address, city: customer.city },
      lines: snapLines, receiptNumber: paymentNumber,
      totals: { grossTotal: m(calc.grossTotal), lineDiscount: m(calc.lineDiscountTotal), subtotal: m(calc.subtotal), invoiceDiscount: m(calc.invoiceDiscount), tax: m(calc.tax), taxLabel: settings.tax.label, total: m(calc.total), paid: m(calc.paid), invoiceBalance: m(calc.invoiceBalance), previousBalance: m(calc.previousBalance), grandBalance: m(calc.grandBalance) },
      postedAt: new Date().toISOString(),
    };
    await tx.update(schema.sales).set({ journalEntryId: je, cogs: m(cogsTotal), hasProvisionalCost: provisional, snapshot }).where(eq(schema.sales.id, sale.id));
    await audit(tx, ctx, {
      action: opts.correctsId ? "sale_corrected_post" : "sale_posted", entity: "sale", entityId: sale.id, reference: number, reason: opts.correctionReason ?? (stockOverride ? data.stockOverrideReason : null),
      newValues: { total: m(calc.total), paid: m(calc.paid), stockOverride, priceOverrides: resolved.filter((x) => x.priceSource === "override").map((x) => ({ product: x.vu.product.name, rate: x.rate, standard: x.standardRate ? m(x.standardRate) : null, reason: x.priceOverrideReason })) },
    });
    return { id: sale.id, number, duplicate: false as const, total: m(calc.total), grandBalance: m(calc.grandBalance), invoiceBalance: m(calc.invoiceBalance), cogs: m(cogsTotal) };
  };
  if (opts.tx) return run(opts.tx);
  try {
    return await db.transaction(run);
  } catch (e) {
    if (isUniqueViolation(e, "sales_idem") && data.idempotencyKey) {
      const existing = await db.query.sales.findFirst({ where: and(eq(schema.sales.organizationId, ctx.organizationId), eq(schema.sales.idempotencyKey, data.idempotencyKey)) });
      if (existing) return { id: existing.id, number: existing.number, duplicate: true as const };
    }
    throw e;
  }
}

export async function saleOutstanding(tx: Tx | typeof db, saleId: string) {
  const s = await tx.query.sales.findFirst({ where: eq(schema.sales.id, saleId) });
  if (!s) throw new NotFoundError();
  const [a] = await tx.execute<{ s: string }>(sql`select coalesce(sum(pa.amount),0) s from payment_allocations pa join payments p on p.id = pa.payment_id
    where pa.document_type='sale' and pa.document_id=${saleId} and p.status='posted'`);
  const [ret] = await tx.execute<{ s: string }>(sql`select coalesce(sum(total),0) s from sale_returns where sale_id=${saleId} and status='posted' and settlement='adjust_balance'`);
  return D(s.total).minus(D(a.s)).minus(D(ret.s));
}

// ───────────────────────── Sales returns ─────────────────────────
export const saleReturnSchema = z.object({
  saleId: z.string().uuid(),
  date: dateStr,
  reason: z.string().trim().min(3, "Reason is required"),
  settlement: z.enum(["adjust_balance", "refund"]),
  refundAccountId: z.string().uuid().optional().nullable(),
  refundMethod: z.string().default("cash"),
  lines: z.array(z.object({
    allocationId: z.string().uuid(),
    quantity: z.coerce.number().nonnegative(), // base units
    disposition: z.enum(["sellable", "damaged", "expired", "quarantined"]),
  })).min(1),
});

export async function postSaleReturn(ctx: Ctx, input: z.input<typeof saleReturnSchema>) {
  requirePerm(ctx, "sales.return");
  const data = saleReturnSchema.parse(input);
  const lines = data.lines.filter((l) => l.quantity > 0);
  if (!lines.length) throw new AppError("Enter a return quantity for at least one line.");
  return db.transaction(async (tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    const lockedSale = await tx.execute<{ id: string }>(sql`select id from sales where id = ${data.saleId} and organization_id = ${ctx.organizationId} for update`);
    if (!lockedSale[0]) throw new NotFoundError("Invoice not found.");
    const sale = (await tx.query.sales.findFirst({ where: eq(schema.sales.id, data.saleId) }))!;
    if (sale.status !== "posted") throw new AppError("Only posted invoices can be returned.");
    if (data.date < sale.date) throw new AppError("Return date cannot be before the invoice date.");
    await tx.execute(sql`select id from customers where id = ${sale.customerId} for update`);
    const sLines = await tx.select().from(schema.saleLines).where(eq(schema.saleLines.saleId, sale.id));
    const allocs = await tx.select().from(schema.saleAllocations).where(sql`${schema.saleAllocations.saleLineId} in (select id from sale_lines where sale_id = ${sale.id})`);
    const prior = await tx.execute<{ allocation_id: string; s: string }>(sql`select srl.allocation_id, coalesce(sum(srl.base_quantity),0) s
      from sale_return_lines srl join sale_returns sr on sr.id = srl.return_id where sr.sale_id = ${sale.id} and sr.status='posted' group by srl.allocation_id`);
    const priorMap = new Map(prior.map((p) => [p.allocation_id, D(p.s)]));
    const batchIds = lines.map((l) => allocs.find((a) => a.id === l.allocationId)?.batchId).filter((x): x is string => !!x);
    const batchMap = await lockBatches(tx, ctx.organizationId, batchIds);

    const number = await nextNumber(tx, ctx.organizationId, "sale_return", settings.documents.prefixes.saleReturn, settings.documents.numberPadding);
    const [ret] = await tx.insert(schema.saleReturns).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, number, saleId: sale.id, customerId: sale.customerId, date: data.date, reason: data.reason,
      grossAmount: "0", total: "0", settlement: data.settlement, createdBy: ctx.userId,
    }).returning();
    let gross = D(0), disc = D(0), tax = D(0), total = D(0), cogsBack = D(0), lossValue = D(0);
    for (const l of lines) {
      const a = allocs.find((x) => x.id === l.allocationId);
      if (!a) throw new AppError("Return line does not belong to this invoice.");
      if (a.isOverride && !a.batchId) throw new AppError("This line was sold without stock and has not been reconciled yet. Reconcile the stock exception first.");
      const sl = sLines.find((x) => x.id === a.saleLineId)!;
      const qty = round3(l.quantity);
      const already = priorMap.get(a.id) ?? D(0);
      if (qty.plus(already).gt(D(a.baseQuantity))) throw new AppError(`Cannot return more than sold from this batch (sold ${a.baseQuantity}, already returned ${already}).`);
      // Original prices: proportional share of the line's gross, discounts and tax (by base quantity).
      const share = qty.div(D(sl.baseQuantity));
      const lGross = round2(D(sl.gross).mul(share));
      const lDisc = round2(D(sl.discount).plus(sl.allocatedInvoiceDiscount).mul(share));
      const lTax = round2(D(sl.tax).mul(share));
      const amount = lGross.minus(lDisc).plus(lTax);
      const lCogs = a.unitCost === null ? D(0) : round2(qty.mul(D(a.unitCost)));
      gross = gross.plus(lGross); disc = disc.plus(lDisc); tax = tax.plus(lTax); total = total.plus(amount); cogsBack = cogsBack.plus(lCogs);

      let targetBatchId: string | null = a.batchId;
      const b = a.batchId ? batchMap.get(a.batchId)! : null;
      if (l.disposition === "damaged") {
        lossValue = lossValue.plus(lCogs);
        targetBatchId = null;
      } else if ((l.disposition === "quarantined" || l.disposition === "expired" || (b && isExpired(b, data.date))) && b) {
        // Returned goods that must not be resold go into a quarantine batch with the same cost and expiry.
        const qNo = `${b.batchNo}-Q`;
        let qb = await tx.query.batches.findFirst({ where: and(eq(schema.batches.organizationId, ctx.organizationId), eq(schema.batches.branchId, ctx.branchId), eq(schema.batches.variantId, b.variantId), eq(schema.batches.batchNo, qNo)) });
        if (!qb) {
          [qb] = await tx.insert(schema.batches).values({
            organizationId: ctx.organizationId, branchId: ctx.branchId, variantId: b.variantId, batchNo: qNo, supplierId: b.supplierId, purchaseId: b.purchaseId,
            receivedDate: data.date, mfgDate: b.mfgDate, expiryDate: b.expiryDate, receivedQty: "0", availableQty: "0", unitCost: b.unitCost, saleRate: b.saleRate,
            status: "quarantined", costProvisional: b.costProvisional, notes: `Customer returns from ${b.batchNo}`,
          }).returning();
        }
        await tx.update(schema.batches).set({ receivedQty: sql`${schema.batches.receivedQty} + ${q(qty)}` }).where(eq(schema.batches.id, qb.id));
        targetBatchId = qb.id;
      } else if (b && b.status !== "active" && b.status !== "quarantined") {
        throw new AppError(`Batch ${b.batchNo} is ${b.status}; choose 'quarantined' or 'damaged' disposition.`);
      }
      const [rl] = await tx.insert(schema.saleReturnLines).values({
        returnId: ret.id, saleLineId: sl.id, allocationId: a.id, batchId: targetBatchId, variantId: sl.variantId, baseQuantity: q(qty), gross: m(lGross),
        discount: m(lDisc), tax: m(lTax), amount: m(amount), unitCost: a.unitCost, cogs: m(lCogs), disposition: l.disposition,
      }).returning();
      if (targetBatchId) {
        await moveStock(tx, ctx, { variantId: sl.variantId, batchId: targetBatchId, date: data.date, type: "sale_return", quantity: qty, unitCost: a.unitCost, costProvisional: a.costProvisional, sourceType: "sale_return", sourceId: ret.id, sourceLineId: rl.id, reason: data.reason });
      } else {
        await moveStock(tx, ctx, { variantId: sl.variantId, batchId: null, date: data.date, type: "sale_return", quantity: qty, unitCost: a.unitCost, sourceType: "sale_return", sourceId: ret.id, sourceLineId: rl.id, reason: data.reason });
        await moveStock(tx, ctx, { variantId: sl.variantId, batchId: null, date: data.date, type: "damage", quantity: qty.neg(), unitCost: a.unitCost, sourceType: "sale_return", sourceId: ret.id, sourceLineId: rl.id, reason: `Returned damaged: ${data.reason}` });
      }
    }
    const je = await postJournal(tx, ctx, {
      date: data.date, sourceType: "sale_return", sourceId: ret.id, memo: `${number} return against ${sale.number}`,
      lines: [
        { key: "SALES_RETURNS", debit: gross },
        { key: "SALES_DISCOUNTS", credit: disc },
        { key: "TAX_PAYABLE", debit: tax },
        { key: "AR", credit: total, partyType: "customer", partyId: sale.customerId },
        { key: "INVENTORY", debit: cogsBack.minus(lossValue) },
        { key: "INVENTORY_LOSS", debit: lossValue },
        { key: "COGS", credit: cogsBack },
      ],
    });
    let refundAmount = D(0); let moneyAccountId: string | null = null;
    if (data.settlement === "refund") {
      if (!data.refundAccountId) throw new AppError("Select the account used for the refund.");
      const acc = await getMoneyAccount(tx, ctx.organizationId, data.refundAccountId);
      const { assertCanWithdraw } = await import("../accounting/ledger");
      await assertCanWithdraw(tx, ctx.organizationId, acc.id, total);
      refundAmount = total; moneyAccountId = acc.id;
      const refNo = await nextNumber(tx, ctx.organizationId, "refund", settings.documents.prefixes.refund, settings.documents.numberPadding);
      const [pay] = await tx.insert(schema.payments).values({
        organizationId: ctx.organizationId, branchId: ctx.branchId, number: refNo, kind: "customer_refund", partyType: "customer", partyId: sale.customerId,
        date: data.date, amount: m(total), method: data.refundMethod, moneyAccountId: acc.id, narration: `Refund for return ${number}`, sourceType: "sale_return", sourceId: ret.id, createdBy: ctx.userId,
      }).returning();
      const pj = await postJournal(tx, ctx, {
        date: data.date, sourceType: "payment", sourceId: pay.id, memo: `${refNo} refund to customer`,
        lines: [{ key: "AR", debit: total, partyType: "customer", partyId: sale.customerId }, { accountId: acc.ledgerAccountId, credit: total, moneyAccountId: acc.id }],
      });
      await tx.update(schema.payments).set({ journalEntryId: pj }).where(eq(schema.payments.id, pay.id));
    }
    await tx.update(schema.saleReturns).set({ grossAmount: m(gross), discountAmount: m(disc), tax: m(tax), total: m(total), cogs: m(cogsBack), journalEntryId: je, refundAmount: m(refundAmount), moneyAccountId }).where(eq(schema.saleReturns.id, ret.id));
    await audit(tx, ctx, { action: "sale_return_posted", entity: "sale_return", entityId: ret.id, reference: number, reason: data.reason, newValues: { total: m(total), settlement: data.settlement } });
    return { id: ret.id, number, total: m(total) };
  });
}

// ───────────────────────── Void / correction ─────────────────────────
export async function saleVoidImpact(tx: Tx | typeof db, ctx: Ctx, saleId: string) {
  const s = await tx.query.sales.findFirst({ where: and(eq(schema.sales.id, saleId), eq(schema.sales.organizationId, ctx.organizationId)) });
  if (!s) throw new NotFoundError();
  const blockers: string[] = [];
  if (s.status !== "posted") blockers.push(`Invoice is ${s.status}.`);
  const rets = await tx.select().from(schema.saleReturns).where(and(eq(schema.saleReturns.saleId, saleId), eq(schema.saleReturns.status, "posted")));
  if (rets.length) blockers.push(`Invoice has posted returns (${rets.map((r) => r.number).join(", ")}).`);
  const other = await tx.execute<{ number: string }>(sql`select p.number from payment_allocations pa join payments p on p.id = pa.payment_id
    where pa.document_type='sale' and pa.document_id=${saleId} and p.status='posted' and (p.source_id is distinct from ${saleId})`);
  for (const o of other) blockers.push(`Receipt ${o.number} is allocated to this invoice. Void that receipt first.`);
  const reconciled = await tx.execute<{ id: string }>(sql`select id from stock_exceptions where sale_id = ${saleId} and status = 'reconciled'`);
  if (reconciled.length) blockers.push("A stock exception from this invoice was already reconciled; reverse it with a stock adjustment first.");
  const lines = await tx.select().from(schema.saleLines).where(eq(schema.saleLines.saleId, saleId));
  return { sale: s, blockers, impact: { receivableReducedBy: m(D(s.total).minus(s.paid)), immediatePaymentReversed: s.paid, revenueReversed: s.total, cogsReversed: s.cogs, stockRestored: lines.map((l) => ({ line: l.lineNo, qty: l.baseQuantity })) } };
}

export async function voidSale(ctx: Ctx, saleId: string, reason: string, txArg?: Tx) {
  requirePerm(ctx, "sales.correct");
  if (!reason || reason.trim().length < 3) throw new AppError("A reason is required.");
  const run = async (tx: Tx) => {
    await tx.execute(sql`select id from sales where id = ${saleId} and organization_id = ${ctx.organizationId} for update`);
    const { sale, blockers, impact } = await saleVoidImpact(tx, ctx, saleId);
    if (blockers.length) throw new AppError(blockers.join(" "), "BLOCKED");
    const date = todayPK() > sale.date ? todayPK() : sale.date;
    const lines = await tx.select().from(schema.saleLines).where(eq(schema.saleLines.saleId, saleId));
    const allocs = lines.length ? await tx.select().from(schema.saleAllocations).where(sql`${schema.saleAllocations.saleLineId} in (select id from sale_lines where sale_id = ${saleId})`) : [];
    await lockBatches(tx, ctx.organizationId, allocs.map((a) => a.batchId).filter((x): x is string => !!x));
    for (const a of allocs) {
      const l = lines.find((x) => x.id === a.saleLineId)!;
      await moveStock(tx, ctx, { variantId: l.variantId, batchId: a.batchId, date, type: "reversal", quantity: D(a.baseQuantity), unitCost: a.unitCost, costProvisional: a.costProvisional, sourceType: "sale_void", sourceId: saleId, sourceLineId: l.id, reason });
    }
    await tx.update(schema.stockExceptions).set({ status: "reconciled", reconciledAt: new Date(), reconciledBy: ctx.userId, reconciliationNotes: `Invoice voided: ${reason}` }).where(and(eq(schema.stockExceptions.saleId, saleId), eq(schema.stockExceptions.status, "open")));
    await reverseJournal(tx, ctx, sale.journalEntryId, date, `Void ${sale.number}: ${reason}`);
    const pays = await tx.select().from(schema.payments).where(and(eq(schema.payments.sourceType, "sale"), eq(schema.payments.sourceId, saleId), eq(schema.payments.status, "posted")));
    for (const p of pays) {
      await reverseJournal(tx, ctx, p.journalEntryId, date, `Void ${p.number} with ${sale.number}`);
      await tx.update(schema.payments).set({ status: "voided" }).where(eq(schema.payments.id, p.id));
    }
    await tx.update(schema.sales).set({ status: "voided", correctionReason: reason }).where(eq(schema.sales.id, saleId));
    await tx.insert(schema.documentRevisions).values({ organizationId: ctx.organizationId, documentType: "sale", originalId: saleId, action: "void", reason, impact, createdBy: ctx.userId });
    await audit(tx, ctx, { action: "sale_voided", entity: "sale", entityId: saleId, reference: sale.number, reason, oldValues: { status: "posted", total: sale.total }, newValues: { status: "voided" } });
    return { id: saleId };
  };
  return txArg ? run(txArg) : db.transaction(run);
}

export async function correctSale(ctx: Ctx, originalId: string, reason: string, input: SaleInput) {
  requirePerm(ctx, "sales.correct", "sales.create");
  return db.transaction(async (tx) => {
    await voidSale(ctx, originalId, reason, tx);
    const res = await postSale(ctx, { ...input, idempotencyKey: undefined }, { tx, correctsId: originalId, correctionReason: reason });
    await tx.update(schema.sales).set({ status: "corrected" }).where(eq(schema.sales.id, originalId));
    await tx.update(schema.documentRevisions).set({ action: "correct", replacementId: res.id }).where(and(eq(schema.documentRevisions.originalId, originalId), eq(schema.documentRevisions.documentType, "sale")));
    return res;
  });
}
