import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { DbOrTx, Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { D, m, q, r, round2, sum } from "@/lib/money";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { postJournal } from "../accounting/ledger";

export type Batch = typeof schema.batches.$inferSelect;

/** Lock batches in a stable order to prevent deadlocks between concurrent sales. */
export async function lockBatches(tx: DbOrTx, organizationId: string, ids: string[]): Promise<Map<string, Batch>> {
  const unique = [...new Set(ids)].sort();
  if (unique.length === 0) return new Map();
  await tx.execute(sql`select id from batches where id in ${unique} order by id for update`);
  const rows = await tx.select().from(schema.batches).where(and(inArray(schema.batches.id, unique), eq(schema.batches.organizationId, organizationId)));
  if (rows.length !== unique.length) throw new AppError("One or more selected batches were not found.");
  return new Map(rows.map((b) => [b.id, b]));
}

export function isExpired(b: Pick<Batch, "expiryDate">, onDate: string) {
  return !!b.expiryDate && b.expiryDate < onDate;
}

/** Record a stock movement and update the batch's available quantity in the same transaction. */
export async function moveStock(tx: DbOrTx, ctx: Ctx, mv: {
  variantId: string; batchId: string | null; date: string; type: string; quantity: string | number | ReturnType<typeof D>;
  unitCost: string | null; costProvisional?: boolean; sourceType: string; sourceId?: string | null; sourceLineId?: string | null; reason?: string | null;
}) {
  const qn = D(mv.quantity as never);
  const value = mv.unitCost === null ? null : m(qn.mul(D(mv.unitCost)));
  await tx.insert(schema.stockMovements).values({
    organizationId: ctx.organizationId, branchId: ctx.branchId, variantId: mv.variantId, batchId: mv.batchId, date: mv.date, type: mv.type,
    quantity: q(qn), unitCost: mv.unitCost === null ? null : r(mv.unitCost), value, costProvisional: !!mv.costProvisional,
    sourceType: mv.sourceType, sourceId: mv.sourceId ?? null, sourceLineId: mv.sourceLineId ?? null, reason: mv.reason ?? null, createdBy: ctx.userId,
  });
  if (mv.batchId) {
    await tx.update(schema.batches).set({ availableQty: sql`${schema.batches.availableQty} + ${q(qn)}`, updatedAt: new Date() })
      .where(eq(schema.batches.id, mv.batchId));
  }
}

export async function variantWithUnits(tx: DbOrTx, organizationId: string, variantId: string) {
  const v = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.id, variantId), eq(schema.productVariants.organizationId, organizationId)) });
  if (!v) throw new NotFoundError("Product variant not found.");
  const unitsRows = await tx.select().from(schema.variantUnits).where(eq(schema.variantUnits.variantId, variantId));
  const product = await tx.query.products.findFirst({ where: eq(schema.products.id, v.productId) });
  return { variant: v, product: product!, units: unitsRows };
}

/** Resolve the base-unit conversion factor for a unit on a variant, rejecting unconfigured conversions. */
export function factorFor(units: (typeof schema.variantUnits.$inferSelect)[], baseUnitId: string, unitId: string, purpose: "sale" | "purchase") {
  if (unitId === baseUnitId) return D(1);
  const u = units.find((x) => x.unitId === unitId);
  if (!u) throw new AppError("The selected unit has no conversion configured for this product. Configure it under Products first.");
  if (purpose === "sale" && !u.forSale) throw new AppError("This unit is not enabled for sales on this product.");
  if (purpose === "purchase" && !u.forPurchase) throw new AppError("This unit is not enabled for purchases on this product.");
  return D(u.factor);
}

// ───────────────────────── Adjustments ─────────────────────────
export const adjustmentSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(["increase", "decrease", "damage", "expiry", "disposal", "quarantine", "release"]),
  reason: z.string().trim().min(3, "Reason is required"),
  notes: z.string().optional(),
  lines: z.array(z.object({
    batchId: z.string().uuid(),
    quantity: z.coerce.number().positive("Quantity must be positive"), // base units, unsigned
    unitCost: z.coerce.number().nonnegative().optional(), // only for increases of a batch with unknown cost
  })).min(1),
});

const ADJ_SIGN: Record<string, 1 | -1 | 0> = { increase: 1, decrease: -1, damage: -1, expiry: -1, disposal: -1, quarantine: 0, release: 0 };

export async function postAdjustment(ctx: Ctx, input: z.input<typeof adjustmentSchema>, txArg?: Tx) {
  requirePerm(ctx, "inventory.adjust");
  const data = adjustmentSchema.parse(input);
  const run = async (tx: Tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    const batches = await lockBatches(tx, ctx.organizationId, data.lines.map((l) => l.batchId));
    const number = await nextNumber(tx, ctx.organizationId, "adjustment", settings.documents.prefixes.adjustment, settings.documents.numberPadding);
    const [adj] = await tx.insert(schema.stockAdjustments).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, number, date: data.date, type: data.type, reason: data.reason, notes: data.notes, createdBy: ctx.userId,
    }).returning();
    let total = D(0);
    let provisional = false;
    for (const line of data.lines) {
      const b = batches.get(line.batchId)!;
      const sign = ADJ_SIGN[data.type];
      const qty = D(line.quantity);
      if (data.type === "quarantine") {
        if (b.status !== "active") throw new AppError(`Batch ${b.batchNo} is not active.`);
        await tx.update(schema.batches).set({ status: "quarantined", updatedAt: new Date() }).where(eq(schema.batches.id, b.id));
      } else if (data.type === "release") {
        if (b.status !== "quarantined") throw new AppError(`Batch ${b.batchNo} is not quarantined.`);
        if (isExpired(b, data.date)) throw new AppError(`Batch ${b.batchNo} is expired and cannot be released for sale. Dispose of it or return it to the supplier.`);
        await tx.update(schema.batches).set({ status: "active", updatedAt: new Date() }).where(eq(schema.batches.id, b.id));
      }
      if (sign < 0 && D(b.availableQty).lt(qty)) throw new AppError(`Batch ${b.batchNo} only has ${b.availableQty} available.`);
      if (sign > 0 && isExpired(b, data.date)) throw new AppError(`Cannot add stock to expired batch ${b.batchNo}.`);
      let unitCost = b.unitCost;
      if (sign > 0 && unitCost === null) {
        if (line.unitCost === undefined) provisional = true;
        else {
          unitCost = r(line.unitCost);
          await tx.update(schema.batches).set({ unitCost, costProvisional: false }).where(eq(schema.batches.id, b.id));
        }
      }
      if (unitCost === null && sign !== 0) provisional = true;
      const value = unitCost === null ? D(0) : round2(qty.mul(D(unitCost)));
      total = total.plus(sign === 0 ? 0 : value);
      await tx.insert(schema.stockAdjustmentLines).values({ adjustmentId: adj.id, variantId: b.variantId, batchId: b.id, quantity: q(qty.mul(sign || 1)), unitCost, value: m(value) });
      await moveStock(tx, ctx, {
        variantId: b.variantId, batchId: sign === 0 ? null : b.id, date: data.date,
        type: sign === 0 ? data.type : sign > 0 ? "adjustment_in" : data.type === "decrease" ? "adjustment_out" : data.type,
        quantity: sign === 0 ? 0 : qty.mul(sign), unitCost, costProvisional: unitCost === null,
        sourceType: "adjustment", sourceId: adj.id, reason: data.reason,
      });
      if (data.type === "disposal" && D(b.availableQty).minus(qty).isZero()) {
        await tx.update(schema.batches).set({ status: "disposed" }).where(eq(schema.batches.id, b.id));
      }
    }
    let journalEntryId: string | null = null;
    const sign = ADJ_SIGN[data.type];
    if (sign !== 0 && total.gt(0)) {
      journalEntryId = await postJournal(tx, ctx, {
        date: data.date, sourceType: "adjustment", sourceId: adj.id, memo: `${number} ${data.type}: ${data.reason}`,
        lines: sign > 0
          ? [{ key: "INVENTORY", debit: total }, { key: "INVENTORY_GAIN", credit: total }]
          : [{ key: "INVENTORY_LOSS", debit: total }, { key: "INVENTORY", credit: total }],
      });
    }
    await tx.update(schema.stockAdjustments).set({ totalValue: m(total), journalEntryId }).where(eq(schema.stockAdjustments.id, adj.id));
    await audit(tx, ctx, { action: "stock_adjustment", entity: "stock_adjustment", entityId: adj.id, reference: number, reason: data.reason, newValues: { ...data, total: m(total), provisional } });
    return { id: adj.id, number, total: m(total), provisional };
  };
  return txArg ? run(txArg) : db.transaction(run);
}

// ───────────────────────── Exception reconciliation ─────────────────────────
export const reconcileSchema = z.object({
  exceptionId: z.string().uuid(),
  batchId: z.string().uuid().nullable(), // batch the oversold goods are now taken from; null = accept as count adjustment
  notes: z.string().trim().min(3, "Notes are required"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * Close an insufficient-stock override. When a batch is chosen, the oversold quantity is deducted from it and,
 * if the original sale had no known cost, COGS is posted now at that batch's actual cost.
 * When the override was against a batch that went negative, the exception is closed once that batch is no longer negative.
 */
export async function reconcileException(ctx: Ctx, input: z.input<typeof reconcileSchema>) {
  requirePerm(ctx, "inventory.reconcile");
  const data = reconcileSchema.parse(input);
  return db.transaction(async (tx) => {
    const rows = await tx.execute<{ id: string }>(sql`select id from stock_exceptions where id = ${data.exceptionId} and organization_id = ${ctx.organizationId} for update`);
    if (!rows[0]) throw new NotFoundError();
    const ex = (await tx.query.stockExceptions.findFirst({ where: eq(schema.stockExceptions.id, data.exceptionId) }))!;
    if (ex.status !== "open") throw new AppError("This exception is already reconciled.");
    if (ex.batchId) {
      const b = (await lockBatches(tx, ctx.organizationId, [ex.batchId])).get(ex.batchId)!;
      if (D(b.availableQty).lt(0)) throw new AppError(`Batch ${b.batchNo} is still negative (${b.availableQty}). Receive or count stock into it first.`);
    } else {
      if (!data.batchId) throw new AppError("Select the batch the oversold quantity was actually taken from.");
      const b = (await lockBatches(tx, ctx.organizationId, [data.batchId])).get(data.batchId)!;
      if (b.variantId !== ex.variantId) throw new AppError("Batch belongs to a different product variant.");
      if (D(b.availableQty).lt(D(ex.quantity))) throw new AppError(`Batch ${b.batchNo} only has ${b.availableQty} available.`);
      await moveStock(tx, ctx, {
        variantId: b.variantId, batchId: b.id, date: data.date, type: "reconciliation", quantity: D(ex.quantity).neg(), unitCost: b.unitCost,
        costProvisional: b.unitCost === null, sourceType: "stock_exception", sourceId: ex.id, reason: data.notes,
      });
      if (b.unitCost !== null) {
        const cost = round2(D(ex.quantity).mul(D(b.unitCost)));
        await postJournal(tx, ctx, {
          date: data.date, sourceType: "stock_exception", sourceId: ex.id, memo: `COGS for reconciled oversale`,
          lines: [{ key: "COGS", debit: cost }, { key: "INVENTORY", credit: cost }],
        });
        if (ex.allocationId) {
          await tx.update(schema.saleAllocations).set({ batchId: b.id, unitCost: b.unitCost, cost: m(cost), costProvisional: false }).where(eq(schema.saleAllocations.id, ex.allocationId));
          const alloc = await tx.query.saleAllocations.findFirst({ where: eq(schema.saleAllocations.id, ex.allocationId) });
          const lineAllocs = await tx.select().from(schema.saleAllocations).where(eq(schema.saleAllocations.saleLineId, alloc!.saleLineId));
          await tx.update(schema.saleLines).set({ cogs: m(sum(lineAllocs.map((a) => a.cost))), costProvisional: lineAllocs.some((a) => a.costProvisional) }).where(eq(schema.saleLines.id, alloc!.saleLineId));
          if (ex.saleId) {
            const lines = await tx.select().from(schema.saleLines).where(eq(schema.saleLines.saleId, ex.saleId));
            await tx.update(schema.sales).set({ cogs: m(sum(lines.map((l) => l.cogs))), hasProvisionalCost: lines.some((l) => l.costProvisional) }).where(eq(schema.sales.id, ex.saleId));
          }
        }
      }
    }
    await tx.update(schema.stockExceptions).set({ status: "reconciled", reconciledBy: ctx.userId, reconciledAt: new Date(), reconciliationNotes: data.notes }).where(eq(schema.stockExceptions.id, ex.id));
    await audit(tx, ctx, { action: "reconcile_exception", entity: "stock_exception", entityId: ex.id, reason: data.notes, newValues: data });
    return { id: ex.id };
  });
}

/** Stock on hand per variant (base units) for a list of variants. */
export async function variantStock(tx: DbOrTx, organizationId: string, variantIds?: string[]) {
  const cond = variantIds && variantIds.length ? sql`and b.variant_id in ${variantIds}` : sql``;
  return tx.execute<{ variant_id: string; sellable: string; quarantined: string; expired: string; total: string }>(sql`
    select b.variant_id,
      coalesce(sum(case when b.status='active' and (b.expiry_date is null or b.expiry_date >= current_date) then b.available_qty end),0) sellable,
      coalesce(sum(case when b.status='quarantined' then b.available_qty end),0) quarantined,
      coalesce(sum(case when b.status='active' and b.expiry_date < current_date then b.available_qty end),0) expired,
      coalesce(sum(b.available_qty),0) total
    from batches b where b.organization_id = ${organizationId} ${cond} group by b.variant_id`);
}
