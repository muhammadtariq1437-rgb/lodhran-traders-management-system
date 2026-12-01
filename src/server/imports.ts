import ExcelJS from "exceljs";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "./core/context";
import { audit } from "./core/audit";
import { createCustomer, createSupplier } from "./master/parties";
import { createProduct, saveVariant, postOpeningStock } from "./master/products";
import { postOpeningBalanceTx } from "./finance/accounts";

export const IMPORT_KINDS = {
  customers: { label: "Customers", headers: ["name", "farm_name", "phone", "whatsapp", "city", "address", "payment_terms_days", "credit_limit", "opening_balance", "opening_date"] },
  suppliers: { label: "Suppliers", headers: ["name", "contact_person", "phone", "whatsapp", "city", "address", "payment_terms_days", "opening_balance", "opening_date"] },
  products: { label: "Medicines & packings", headers: ["product_name", "category", "manufacturer", "variant_name", "sku", "barcode", "base_unit_code", "packaging_size", "default_purchase_rate", "default_sale_rate", "minimum_sale_rate", "reorder_level"] },
  opening_stock: { label: "Stock already in shop", headers: ["sku", "batch_no", "quantity", "unit_cost", "sale_rate", "expiry_date", "mfg_date", "as_of_date"] },
} as const;
export type ImportKind = keyof typeof IMPORT_KINDS;

type Row = Record<string, string>;
type RowError = { row: number; field?: string; message: string; duplicate?: boolean };

export async function templateXlsx(kind: ImportKind) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind);
  ws.addRow([...IMPORT_KINDS[kind].headers]).font = { bold: true };
  ws.columns.forEach((c) => (c.width = 20));
  const help = wb.addWorksheet("Instructions");
  help.addRow(["Fill one record per row on the first sheet. Keep the header row unchanged. Dates as YYYY-MM-DD. Amounts as plain numbers."]);
  help.addRow(["Duplicates (existing names/SKUs or repeated rows) are reported and skipped — nothing is silently overwritten."]);
  if (kind === "products") help.addRow(["base_unit_code must be one of: bottle, packet, box, carton, piece, g, kg, ml, L (or a unit you added in settings). Rows for an existing product add a new variant."]);
  if (kind === "customers" || kind === "suppliers") help.addRow(["opening_balance: positive = they owe you (customers) / you owe them (suppliers); negative = advance."]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

export async function parseUpload(fileName: string, data: Buffer): Promise<Row[]> {
  let grid: string[][];
  if (/\.csv$/i.test(fileName)) grid = parseCsv(data.toString("utf8").replace(/^﻿/, ""));
  else if (/\.xlsx$/i.test(fileName)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(data as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    grid = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals = (r.values as unknown[]).slice(1).map((v) => {
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (v && typeof v === "object" && "text" in (v as object)) return String((v as { text: string }).text);
        if (v && typeof v === "object" && "result" in (v as object)) return String((v as { result: unknown }).result ?? "");
        return v === null || v === undefined ? "" : String(v);
      });
      grid.push(vals);
    });
  } else throw new AppError("Upload an .xlsx or .csv file.");
  if (grid.length < 2) throw new AppError("The file has no data rows.");
  if (grid.length > 2001) throw new AppError("Maximum 2,000 rows per import.");
  const headers = grid[0].map((h) => h.trim().toLowerCase());
  return grid.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (s: string) => (s === "" ? null : Number(s.replace(/,/g, "")));

export async function previewImport(ctx: Ctx, kind: ImportKind, fileName: string, rows: Row[]) {
  requirePerm(ctx, "data.import");
  const missing = IMPORT_KINDS[kind].headers.filter((h) => !(h in rows[0]));
  if (missing.length) throw new AppError(`Missing columns: ${missing.join(", ")}. Download the template.`);
  const errors: RowError[] = [];
  const valid: { row: number; data: Row }[] = [];
  const seen = new Set<string>();
  const units = await db.select().from(schema.units).where(eq(schema.units.organizationId, ctx.organizationId));
  for (const [i, r] of rows.entries()) {
    const n = i + 2;
    const errs: RowError[] = [];
    const add = (field: string, message: string, duplicate = false) => errs.push({ row: n, field, message, duplicate });
    if (kind === "customers" || kind === "suppliers") {
      if (!r.name || r.name.length < 2) add("name", "Name is required");
      for (const f of ["payment_terms_days", "credit_limit", "opening_balance"]) if (r[f] && isNaN(num(r[f])!)) add(f, "Must be a number");
      if (r.opening_balance && r.opening_date && !isDate(r.opening_date)) add("opening_date", "Use YYYY-MM-DD");
      const key = r.name?.toLowerCase();
      if (key && seen.has(key)) add("name", "Repeated in file", true);
      const table = kind === "customers" ? schema.customers : schema.suppliers;
      if (key) {
        const ex = await db.select({ id: table.id }).from(table).where(and(eq(table.organizationId, ctx.organizationId), sql`lower(${table.name}) = ${key}`));
        if (ex.length) add("name", "Already exists — skipped (no overwrite)", true);
      }
      if (key) seen.add(key);
    } else if (kind === "products") {
      if (!r.product_name) add("product_name", "Required");
      if (!r.variant_name) add("variant_name", "Required");
      if (!units.find((u) => u.code.toLowerCase() === (r.base_unit_code || "").toLowerCase())) add("base_unit_code", "Unknown unit");
      for (const f of ["default_purchase_rate", "default_sale_rate", "minimum_sale_rate", "reorder_level"]) if (r[f] && (isNaN(num(r[f])!) || num(r[f])! < 0)) add(f, "Must be a non-negative number");
      if (r.sku) {
        if (seen.has(r.sku.toLowerCase())) add("sku", "Repeated in file", true);
        const ex = await db.select({ id: schema.productVariants.id }).from(schema.productVariants).where(and(eq(schema.productVariants.organizationId, ctx.organizationId), eq(schema.productVariants.sku, r.sku)));
        if (ex.length) add("sku", "SKU already exists — skipped", true);
        seen.add(r.sku.toLowerCase());
      }
    } else if (kind === "opening_stock") {
      const v = r.sku ? await db.query.productVariants.findFirst({ where: and(eq(schema.productVariants.organizationId, ctx.organizationId), eq(schema.productVariants.sku, r.sku)) }) : null;
      if (!v) add("sku", "No variant with this SKU");
      if (!r.batch_no) add("batch_no", "Required");
      if (!(num(r.quantity)! > 0)) add("quantity", "Must be > 0");
      if (r.unit_cost && (isNaN(num(r.unit_cost)!) || num(r.unit_cost)! < 0)) add("unit_cost", "Invalid");
      if (r.expiry_date && !isDate(r.expiry_date)) add("expiry_date", "Use YYYY-MM-DD");
      if (r.expiry_date && r.expiry_date < (r.as_of_date || todayPK())) add("expiry_date", "Expired stock cannot be imported as sellable");
      const key = `${r.sku}|${r.batch_no}`.toLowerCase();
      if (seen.has(key)) add("batch_no", "Repeated in file", true);
      if (v && r.batch_no) {
        const ex = await db.query.batches.findFirst({ where: and(eq(schema.batches.variantId, v.id), eq(schema.batches.batchNo, r.batch_no)) });
        if (ex) add("batch_no", "Batch already exists — skipped", true);
      }
      seen.add(key);
    }
    if (errs.length) errors.push(...errs); else valid.push({ row: n, data: r });
  }
  const dupRows = new Set(errors.filter((e) => e.duplicate).map((e) => e.row)).size;
  const invalidRows = new Set(errors.map((e) => e.row)).size;
  const [job] = await db.insert(schema.importJobs).values({
    organizationId: ctx.organizationId, kind, fileName: fileName.slice(0, 200), status: "previewed", totalRows: rows.length, validRows: valid.length,
    invalidRows: invalidRows - dupRows, duplicateRows: dupRows, payload: valid, createdBy: ctx.userId,
  }).returning();
  if (errors.length) await db.insert(schema.importErrors).values(errors.slice(0, 1000).map((e) => ({ jobId: job.id, rowNumber: e.row, field: e.field, message: e.message, isDuplicate: !!e.duplicate })));
  await audit(db, ctx, { action: "import_previewed", entity: "import_job", entityId: job.id, reference: kind, newValues: { total: rows.length, valid: valid.length, errors: errors.length } });
  return { jobId: job.id, total: rows.length, valid: valid.length, invalid: invalidRows - dupRows, duplicates: dupRows, errors: errors.slice(0, 200) };
}

/** Commit all valid rows atomically: either every valid row is created or nothing is. */
export async function commitImport(ctx: Ctx, jobId: string) {
  requirePerm(ctx, "data.import");
  const job = await db.query.importJobs.findFirst({ where: and(eq(schema.importJobs.id, jobId), eq(schema.importJobs.organizationId, ctx.organizationId)) });
  if (!job) throw new NotFoundError();
  if (job.status !== "previewed") throw new AppError("This import was already committed.");
  const rows = (job.payload as { row: number; data: Row }[]) ?? [];
  const units = await db.select().from(schema.units).where(eq(schema.units.organizationId, ctx.organizationId));
  await db.transaction(async (tx) => {
    for (const { data: r } of rows) {
      if (job.kind === "customers") {
        await createCustomer({ ...ctx, permissions: new Set([...ctx.permissions, "customers.manage"]) }, { name: r.name, farmName: r.farm_name, phone: r.phone, whatsapp: r.whatsapp, city: r.city, address: r.address, paymentTermsDays: r.payment_terms_days ? Number(r.payment_terms_days) : null, creditLimit: r.credit_limit ? Number(r.credit_limit) : null, openingBalance: r.opening_balance ? Number(r.opening_balance.replace(/,/g, "")) : 0, openingBalanceDate: r.opening_date || todayPK() }, { tx });
      } else if (job.kind === "suppliers") {
        await createSupplier({ ...ctx, permissions: new Set([...ctx.permissions, "suppliers.manage"]) }, { name: r.name, contactPerson: r.contact_person, phone: r.phone, whatsapp: r.whatsapp, city: r.city, address: r.address, paymentTermsDays: r.payment_terms_days ? Number(r.payment_terms_days) : null, openingBalance: r.opening_balance ? Number(r.opening_balance.replace(/,/g, "")) : 0, openingBalanceDate: r.opening_date || todayPK() }, { tx });
      } else if (job.kind === "products") {
        const pctx = { ...ctx, permissions: new Set([...ctx.permissions, "products.manage" as const]) };
        let product = await tx.query.products.findFirst({ where: and(eq(schema.products.organizationId, ctx.organizationId), sql`lower(${schema.products.name}) = lower(${r.product_name})`) });
        if (!product) product = await createProduct(pctx, { name: r.product_name, categoryName: r.category || null, manufacturerName: r.manufacturer || null }, { tx });
        const unit = units.find((u) => u.code.toLowerCase() === r.base_unit_code.toLowerCase())!;
        await saveVariant(pctx, product.id, null, { name: r.variant_name, sku: r.sku || null, barcode: r.barcode || null, packagingSize: r.packaging_size || null, baseUnitId: unit.id, defaultPurchaseRate: r.default_purchase_rate, defaultSaleRate: r.default_sale_rate, minimumSaleRate: r.minimum_sale_rate, reorderLevel: r.reorder_level, conversions: [] } as never, { tx });
      } else if (job.kind === "opening_stock") {
        const v = await tx.query.productVariants.findFirst({ where: and(eq(schema.productVariants.organizationId, ctx.organizationId), eq(schema.productVariants.sku, r.sku)) });
        await postOpeningStock({ ...ctx, permissions: new Set([...ctx.permissions, "inventory.adjust" as const]) }, { variantId: v!.id, batchNo: r.batch_no, quantity: Number(r.quantity), unitCost: r.unit_cost === "" ? null : Number(r.unit_cost), saleRate: r.sale_rate === "" ? null : Number(r.sale_rate), expiryDate: r.expiry_date || null, mfgDate: r.mfg_date || null, date: r.as_of_date || todayPK() } as never, { tx });
      }
    }
    await tx.update(schema.importJobs).set({ status: "committed", committedAt: new Date() }).where(eq(schema.importJobs.id, jobId));
    await audit(tx, ctx, { action: "import_committed", entity: "import_job", entityId: jobId, reference: job.kind, newValues: { rows: rows.length } });
  });
  return { created: rows.length };
}

export { postOpeningBalanceTx };
