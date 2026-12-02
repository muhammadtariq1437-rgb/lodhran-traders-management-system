import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { D, r } from "@/lib/money";
import { todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { postJournal } from "../accounting/ledger";
import { moveStock } from "../inventory/stock";

const optText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const optNum = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number({ error: "Must be a number" }).nonnegative().nullable()).optional().transform((v) => v ?? null);

export const productSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  categoryName: optText(80),
  manufacturerName: optText(120),
  brand: optText(80),
  description: optText(1000),
  status: z.enum(["active", "inactive"]).default("active"),
});

async function upsertNamed(tx: Tx, table: typeof schema.categories | typeof schema.manufacturers, organizationId: string, name: string | null) {
  if (!name) return null;
  const found = await tx.select().from(table).where(and(eq(table.organizationId, organizationId), sql`lower(${table.name}) = lower(${name})`));
  if (found[0]) return found[0].id;
  const [row] = await tx.insert(table).values({ organizationId, name }).returning();
  return row.id;
}

export async function createProduct(ctx: Ctx, input: z.input<typeof productSchema>, opts: { tx?: Tx; isDemo?: boolean } = {}) {
  requirePerm(ctx, "products.manage");
  const data = productSchema.parse(input);
  const run = async (tx: Tx) => {
    const dup = await tx.query.products.findFirst({ where: and(eq(schema.products.organizationId, ctx.organizationId), sql`lower(${schema.products.name}) = lower(${data.name})`) });
    if (dup) throw new AppError(`Medicine "${dup.name}" already exists (${dup.code}). Add a new packing to it instead.`);
    const settings = await getSettings(tx, ctx.organizationId);
    const code = await nextNumber(tx, ctx.organizationId, "product", settings.documents.prefixes.product, 4);
    const [p] = await tx.insert(schema.products).values({
      organizationId: ctx.organizationId, code, name: data.name, brand: data.brand, description: data.description, status: data.status,
      categoryId: await upsertNamed(tx, schema.categories, ctx.organizationId, data.categoryName),
      manufacturerId: await upsertNamed(tx, schema.manufacturers, ctx.organizationId, data.manufacturerName),
      requiresConfiguration: true, isDemo: !!opts.isDemo, createdBy: ctx.userId,
    }).returning();
    await audit(tx, ctx, { action: "product_created", entity: "product", entityId: p.id, reference: code, newValues: data });
    return p;
  };
  return opts.tx ? run(opts.tx) : db.transaction(run);
}

export async function updateProduct(ctx: Ctx, id: string, input: z.input<typeof productSchema>) {
  requirePerm(ctx, "products.manage");
  const data = productSchema.parse(input);
  return db.transaction(async (tx) => {
    const old = await tx.query.products.findFirst({ where: and(eq(schema.products.id, id), eq(schema.products.organizationId, ctx.organizationId)) });
    if (!old) throw new NotFoundError();
    const dup = await tx.query.products.findFirst({ where: and(eq(schema.products.organizationId, ctx.organizationId), sql`lower(${schema.products.name}) = lower(${data.name})`, ne(schema.products.id, id)) });
    if (dup) throw new AppError(`Another product is already named "${dup.name}".`);
    await tx.update(schema.products).set({
      name: data.name, brand: data.brand, description: data.description, status: data.status, updatedAt: new Date(),
      categoryId: await upsertNamed(tx, schema.categories, ctx.organizationId, data.categoryName),
      manufacturerId: await upsertNamed(tx, schema.manufacturers, ctx.organizationId, data.manufacturerName),
    }).where(eq(schema.products.id, id));
    await audit(tx, ctx, { action: "product_updated", entity: "product", entityId: id, reference: old.code, oldValues: old, newValues: data });
  });
}

export const variantSchema = z.object({
  name: z.string().trim().min(1, "Variant name is required").max(80),
  sku: z.string().trim().max(40).optional().nullable().transform((v) => v || null),
  barcode: optText(60),
  packagingSize: optText(60),
  baseUnitId: z.string().uuid("Select a base unit"),
  defaultPurchaseRate: optNum,
  defaultSaleRate: optNum,
  minimumSaleRate: optNum,
  reorderLevel: optNum,
  status: z.enum(["active", "inactive"]).default("active"),
  conversions: z.array(z.object({
    unitId: z.string().uuid(),
    factor: z.coerce.number().positive("Conversion factor must be positive"),
    forPurchase: z.boolean().default(true),
    forSale: z.boolean().default(true),
  })).default([]),
});

function validateVariant(data: z.output<typeof variantSchema>) {
  const seen = new Set<string>();
  for (const c of data.conversions) {
    if (c.unitId === data.baseUnitId) throw new AppError("The smallest unit is always 1 — do not add it again.");
    if (seen.has(c.unitId)) throw new AppError("Each unit can be added only once.");
    seen.add(c.unitId);
  }
  if (data.minimumSaleRate != null && data.defaultSaleRate != null && data.minimumSaleRate > data.defaultSaleRate) throw new AppError("Minimum sale rate cannot exceed the default sale rate.");
}

export async function saveVariant(ctx: Ctx, productId: string, variantId: string | null, input: z.input<typeof variantSchema>, opts: { tx?: Tx; isDemo?: boolean } = {}) {
  requirePerm(ctx, "products.manage");
  const data = variantSchema.parse(input);
  validateVariant(data);
  const run = async (tx: Tx) => {
    const product = await tx.query.products.findFirst({ where: and(eq(schema.products.id, productId), eq(schema.products.organizationId, ctx.organizationId)) });
    if (!product) throw new NotFoundError("Product not found.");
    const sku = data.sku ?? `${product.code}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const dupSku = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.organizationId, ctx.organizationId), eq(schema.productVariants.sku, sku), variantId ? ne(schema.productVariants.id, variantId) : sql`true`) });
    if (dupSku) throw new AppError(`Code ${sku} is already used.`);
    if (data.barcode) {
      const dupBc = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.organizationId, ctx.organizationId), eq(schema.productVariants.barcode, data.barcode), variantId ? ne(schema.productVariants.id, variantId) : sql`true`) });
      if (dupBc) throw new AppError(`Barcode ${data.barcode} is already used.`);
    }
    const values = {
      name: data.name, sku, barcode: data.barcode, packagingSize: data.packagingSize, baseUnitId: data.baseUnitId, status: data.status,
      defaultPurchaseRate: data.defaultPurchaseRate != null ? r(data.defaultPurchaseRate) : null,
      defaultSaleRate: data.defaultSaleRate != null ? r(data.defaultSaleRate) : null,
      minimumSaleRate: data.minimumSaleRate != null ? r(data.minimumSaleRate) : null,
      reorderLevel: data.reorderLevel != null ? String(data.reorderLevel) : null,
    };
    let id = variantId;
    if (variantId) {
      const old = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.id, variantId), eq(schema.productVariants.productId, productId)) });
      if (!old) throw new NotFoundError("Medicine packing not found.");
      if (old.baseUnitId !== data.baseUnitId) {
        const used = await tx.execute(sql`select 1 from stock_movements where variant_id = ${variantId} limit 1`);
        if (used.length) throw new AppError("The smallest unit cannot change after stock was added. Add a new packing instead.");
      }
      await tx.update(schema.productVariants).set({ ...values, updatedAt: new Date() }).where(eq(schema.productVariants.id, variantId));
      const existingConv = await tx.select().from(schema.variantUnits).where(eq(schema.variantUnits.variantId, variantId));
      for (const ec of existingConv) {
        const next = data.conversions.find((c) => c.unitId === ec.unitId);
        if (!next || !D(next.factor).eq(D(ec.factor))) {
          const used = await tx.execute(sql`select 1 from sale_lines where variant_id=${variantId} and unit_id=${ec.unitId} union all select 1 from purchase_lines where variant_id=${variantId} and unit_id=${ec.unitId} limit 1`);
          if (used.length) throw new AppError("This unit is already used on saved bills, so it cannot be changed.");
        }
      }
      await tx.delete(schema.variantUnits).where(eq(schema.variantUnits.variantId, variantId));
      await audit(tx, ctx, { action: "variant_updated", entity: "variant", entityId: variantId, reference: sku, oldValues: old, newValues: data });
    } else {
      const [v] = await tx.insert(schema.productVariants).values({ ...values, organizationId: ctx.organizationId, productId, isDemo: !!opts.isDemo }).returning();
      id = v.id;
      await audit(tx, ctx, { action: "variant_created", entity: "variant", entityId: v.id, reference: sku, newValues: data });
    }
    for (const c of data.conversions) {
      await tx.insert(schema.variantUnits).values({ variantId: id!, unitId: c.unitId, factor: String(c.factor), forPurchase: c.forPurchase, forSale: c.forSale });
    }
    // A product is configured once it has at least one variant with a base unit and a sale rate.
    const configured = await tx.execute(sql`select 1 from product_variants where product_id=${productId} and default_sale_rate is not null limit 1`);
    await tx.update(schema.products).set({ requiresConfiguration: configured.length === 0 }).where(eq(schema.products.id, productId));
    return { id: id!, sku };
  };
  return opts.tx ? run(opts.tx) : db.transaction(run);
}

export const customerPriceSchema = z.object({
  customerId: z.string().uuid(), variantId: z.string().uuid(), unitId: z.string().uuid(), rate: z.coerce.number().nonnegative(),
});
export async function setCustomerPrice(ctx: Ctx, input: z.input<typeof customerPriceSchema>) {
  requirePerm(ctx, "products.manage");
  const data = customerPriceSchema.parse(input);
  return db.transaction(async (tx) => {
    const existing = await tx.query.customerPrices.findFirst({ where: and(eq(schema.customerPrices.customerId, data.customerId), eq(schema.customerPrices.variantId, data.variantId), eq(schema.customerPrices.unitId, data.unitId)) });
    if (existing) await tx.update(schema.customerPrices).set({ rate: r(data.rate) }).where(eq(schema.customerPrices.id, existing.id));
    else await tx.insert(schema.customerPrices).values({ organizationId: ctx.organizationId, ...data, rate: r(data.rate) });
    await audit(tx, ctx, { action: "customer_price_set", entity: "customer_price", entityId: data.customerId, oldValues: existing, newValues: data });
  });
}
export async function removeCustomerPrice(ctx: Ctx, id: string) {
  requirePerm(ctx, "products.manage");
  return db.transaction(async (tx) => {
    const ex = await tx.query.customerPrices.findFirst({ where: and(eq(schema.customerPrices.id, id), eq(schema.customerPrices.organizationId, ctx.organizationId)) });
    if (!ex) throw new NotFoundError();
    await tx.delete(schema.customerPrices).where(eq(schema.customerPrices.id, id));
    await audit(tx, ctx, { action: "customer_price_removed", entity: "customer_price", entityId: ex.customerId, oldValues: ex });
  });
}

// ───────────────────────── Opening stock ─────────────────────────
export const openingStockSchema = z.object({
  variantId: z.string().uuid(),
  batchNo: z.string().trim().min(1).max(60),
  quantity: z.coerce.number().positive(), // base units
  unitCost: optNum, // unknown cost allowed → provisional, never invented
  saleRate: optNum,
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null),
  mfgDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  supplierId: z.string().uuid().optional().nullable(),
  location: optText(60),
});

/** Opening stock: Dr Inventory / Cr Opening Equity at actual known cost; unknown cost recorded as provisional with no value. */
export async function postOpeningStock(ctx: Ctx, input: z.input<typeof openingStockSchema>, opts: { tx?: Tx; isDemo?: boolean } = {}) {
  requirePerm(ctx, "inventory.adjust");
  const data = openingStockSchema.parse(input);
  const run = async (tx: Tx) => {
    const v = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.id, data.variantId), eq(schema.productVariants.organizationId, ctx.organizationId)) });
    if (!v) throw new NotFoundError("Medicine packing not found.");
    if (data.expiryDate && data.expiryDate < (data.date ?? todayPK())) throw new AppError("Expired stock cannot be added as stock to sell.");
    const clash = await tx.query.batches.findFirst({ where: and(eq(schema.batches.organizationId, ctx.organizationId), eq(schema.batches.variantId, v.id), eq(schema.batches.batchNo, data.batchNo)) });
    if (clash) throw new AppError(`Batch ${data.batchNo} already exists for this product.`);
    const [b] = await tx.insert(schema.batches).values({
      organizationId: ctx.organizationId, branchId: ctx.branchId, variantId: v.id, batchNo: data.batchNo, supplierId: data.supplierId ?? null,
      receivedDate: data.date, mfgDate: data.mfgDate, expiryDate: data.expiryDate, receivedQty: String(data.quantity), availableQty: "0",
      unitCost: data.unitCost != null ? r(data.unitCost) : null, costProvisional: data.unitCost == null,
      saleRate: data.saleRate != null ? r(data.saleRate) : v.defaultSaleRate, location: data.location, isDemo: !!opts.isDemo, notes: "Stock already in shop",
    }).returning();
    await moveStock(tx, ctx, { variantId: v.id, batchId: b.id, date: data.date, type: "opening", quantity: data.quantity, unitCost: b.unitCost, costProvisional: b.unitCost === null, sourceType: "opening_stock", sourceId: b.id });
    if (b.unitCost !== null) {
      const value = D(data.quantity).mul(D(b.unitCost));
      await postJournal(tx, ctx, { date: data.date, sourceType: "opening_stock", sourceId: b.id, memo: `Stock already in shop ${data.batchNo}`, lines: [{ key: "INVENTORY", debit: value }, { key: "OPENING_EQUITY", credit: value }] });
    }
    await audit(tx, ctx, { action: "opening_stock_posted", entity: "batch", entityId: b.id, reference: data.batchNo, newValues: data });
    return b;
  };
  return opts.tx ? run(opts.tx) : db.transaction(run);
}

// ───────────────────────── Simple one-step medicine setup ─────────────────────────
export const quickMedicineSchema = z.object({
  productId: z.string().uuid().optional().nullable(), // set rate on an existing medicine (e.g. one of the 39 names)
  name: z.string().trim().max(120).optional(),
  unitId: z.string().uuid("Choose how it is sold (bottle, packet…)"),
  packing: optText(60), // e.g. "1 litre", "500 ml" — becomes the variant name
  saleRate: z.coerce.number().positive("Enter the sale rate"),
  purchaseRate: optNum,
  stockQty: optNum,
  batchNo: optText(60),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null),
  stockDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null),
});

/**
 * Non-technical shortcut: create (or complete) a medicine with one standard packing, its rates and optional
 * opening stock, all in one transaction. Uses the same validated services underneath.
 */
export async function quickSetupMedicine(ctx: Ctx, input: z.input<typeof quickMedicineSchema>) {
  requirePerm(ctx, "products.manage");
  const data = quickMedicineSchema.parse(input);
  if (data.stockQty && data.stockQty > 0) requirePerm(ctx, "inventory.adjust");
  return db.transaction(async (tx) => {
    let productId = data.productId ?? null;
    if (!productId) {
      if (!data.name || data.name.length < 2) throw new AppError("Enter the medicine name.");
      const existing = await tx.query.products.findFirst({ where: and(eq(schema.products.organizationId, ctx.organizationId), sql`lower(${schema.products.name}) = lower(${data.name})`) });
      productId = existing ? existing.id : (await createProduct(ctx, { name: data.name }, { tx })).id;
    }
    const product = await tx.query.products.findFirst({ where: and(eq(schema.products.id, productId), eq(schema.products.organizationId, ctx.organizationId)) });
    if (!product) throw new NotFoundError("Medicine not found.");
    const unit = await tx.query.units.findFirst({ where: and(eq(schema.units.id, data.unitId), eq(schema.units.organizationId, ctx.organizationId)) });
    if (!unit) throw new NotFoundError("Unit not found.");
    const variantName = data.packing || unit.name;
    // Reuse a variant with the same name if the medicine already has one; otherwise create it.
    const existingVariant = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.productId, productId), sql`lower(${schema.productVariants.name}) = lower(${variantName})`) });
    const keepConversions = existingVariant ? (await tx.select().from(schema.variantUnits).where(eq(schema.variantUnits.variantId, existingVariant.id))).map((c) => ({ unitId: c.unitId, factor: Number(c.factor), forPurchase: c.forPurchase, forSale: c.forSale })) : [];
    const saved = await saveVariant(ctx, productId, existingVariant?.id ?? null, {
      name: variantName, sku: existingVariant?.sku ?? null, baseUnitId: existingVariant?.baseUnitId ?? unit.id, packagingSize: data.packing,
      defaultSaleRate: data.saleRate, defaultPurchaseRate: data.purchaseRate ?? (existingVariant?.defaultPurchaseRate ? Number(existingVariant.defaultPurchaseRate) : null),
      reorderLevel: existingVariant?.reorderLevel ? Number(existingVariant.reorderLevel) : null, conversions: keepConversions,
    } as never, { tx });
    if (data.stockQty && data.stockQty > 0) {
      await postOpeningStock(ctx, {
        variantId: saved.id, batchNo: data.batchNo || `OPEN-${todayPK().replace(/-/g, "")}`, quantity: data.stockQty,
        unitCost: data.purchaseRate ?? null, saleRate: data.saleRate, expiryDate: data.expiryDate, date: data.stockDate ?? todayPK(),
      } as never, { tx });
    }
    return { productId, variantId: saved.id };
  });
}
