import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { postOpeningBalanceTx } from "../finance/accounts";

const phone = z.string().trim().max(30).regex(/^[0-9+\-\s()]*$/, "Digits, spaces, + and - only").optional().nullable().transform((v) => v || null);
const optText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

export const partySchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  contactPerson: optText(120),
  phone, phone2: phone, whatsapp: phone,
  email: z.string().trim().email("Invalid email").optional().nullable().or(z.literal("")).transform((v) => v || null),
  address: optText(300),
  city: optText(80),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
  notes: optText(1000),
  status: z.enum(["active", "inactive"]).default("active"),
  openingBalance: z.coerce.number().optional().default(0),
  openingBalanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null),
});
export const customerSchema = partySchema.extend({
  farmName: optText(120),
  creditLimit: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().nonnegative().nullable()).optional(),
});
export const supplierSchema = partySchema;

export async function createCustomer(ctx: Ctx, input: z.input<typeof customerSchema>, opts: { tx?: Tx; isDemo?: boolean } = {}) {
  requirePerm(ctx, "customers.manage");
  const data = customerSchema.parse(input);
  const run = async (tx: Tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    const dup = await tx.query.customers.findFirst({ where: and(eq(schema.customers.organizationId, ctx.organizationId), sql`lower(${schema.customers.name}) = lower(${data.name})`, data.phone ? eq(schema.customers.phone, data.phone) : sql`true`) });
    if (dup && data.phone) throw new AppError(`A customer named "${dup.name}" with this phone already exists (${dup.code}).`);
    const code = await nextNumber(tx, ctx.organizationId, "customer", settings.documents.prefixes.customer, 4);
    const { openingBalance, openingBalanceDate, ...rest } = data;
    const [c] = await tx.insert(schema.customers).values({ ...rest, creditLimit: data.creditLimit != null ? String(data.creditLimit) : null, organizationId: ctx.organizationId, code, isDemo: !!opts.isDemo, createdBy: ctx.userId }).returning();
    if (openingBalance) await postOpeningBalanceTx(tx, ctx, { entityType: "customer", entityId: c.id, amount: openingBalance, date: openingBalanceDate ?? todayPK() });
    await audit(tx, ctx, { action: "customer_created", entity: "customer", entityId: c.id, reference: code, newValues: data });
    return c;
  };
  return opts.tx ? run(opts.tx) : db.transaction(run);
}

export async function updateCustomer(ctx: Ctx, id: string, input: z.input<typeof customerSchema>) {
  requirePerm(ctx, "customers.manage");
  const data = customerSchema.omit({ openingBalance: true, openingBalanceDate: true }).parse(input);
  return db.transaction(async (tx) => {
    const old = await tx.query.customers.findFirst({ where: and(eq(schema.customers.id, id), eq(schema.customers.organizationId, ctx.organizationId)) });
    if (!old) throw new NotFoundError();
    if (old.isWalkIn && data.status === "inactive") throw new AppError("The walk-in customer cannot be deactivated.");
    const [c] = await tx.update(schema.customers).set({ ...data, creditLimit: data.creditLimit != null ? String(data.creditLimit) : null, updatedAt: new Date() }).where(eq(schema.customers.id, id)).returning();
    await audit(tx, ctx, { action: "customer_updated", entity: "customer", entityId: id, reference: old.code, oldValues: old, newValues: data });
    return c;
  });
}

export async function createSupplier(ctx: Ctx, input: z.input<typeof supplierSchema>, opts: { tx?: Tx; isDemo?: boolean } = {}) {
  requirePerm(ctx, "suppliers.manage");
  const data = supplierSchema.parse(input);
  const run = async (tx: Tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    const dup = await tx.query.suppliers.findFirst({ where: and(eq(schema.suppliers.organizationId, ctx.organizationId), sql`lower(${schema.suppliers.name}) = lower(${data.name})`) });
    if (dup) throw new AppError(`Supplier "${dup.name}" already exists (${dup.code}).`);
    const code = await nextNumber(tx, ctx.organizationId, "supplier", settings.documents.prefixes.supplier, 4);
    const { openingBalance, openingBalanceDate, ...rest } = data;
    const [s] = await tx.insert(schema.suppliers).values({ ...rest, organizationId: ctx.organizationId, code, isDemo: !!opts.isDemo, createdBy: ctx.userId }).returning();
    if (openingBalance) await postOpeningBalanceTx(tx, ctx, { entityType: "supplier", entityId: s.id, amount: openingBalance, date: openingBalanceDate ?? todayPK() });
    await audit(tx, ctx, { action: "supplier_created", entity: "supplier", entityId: s.id, reference: code, newValues: data });
    return s;
  };
  return opts.tx ? run(opts.tx) : db.transaction(run);
}

export async function updateSupplier(ctx: Ctx, id: string, input: z.input<typeof supplierSchema>) {
  requirePerm(ctx, "suppliers.manage");
  const data = supplierSchema.omit({ openingBalance: true, openingBalanceDate: true }).parse(input);
  return db.transaction(async (tx) => {
    const old = await tx.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, id), eq(schema.suppliers.organizationId, ctx.organizationId)) });
    if (!old) throw new NotFoundError();
    const dup = await tx.query.suppliers.findFirst({ where: and(eq(schema.suppliers.organizationId, ctx.organizationId), sql`lower(${schema.suppliers.name}) = lower(${data.name})`, ne(schema.suppliers.id, id)) });
    if (dup) throw new AppError(`Supplier "${dup.name}" already exists.`);
    const [s] = await tx.update(schema.suppliers).set({ ...data, updatedAt: new Date() }).where(eq(schema.suppliers.id, id)).returning();
    await audit(tx, ctx, { action: "supplier_updated", entity: "supplier", entityId: id, reference: old.code, oldValues: old, newValues: data });
    return s;
  });
}

export async function postPartyOpening(ctx: Ctx, entityType: "customer" | "supplier", entityId: string, amount: number, date: string) {
  requirePerm(ctx, entityType === "customer" ? "customers.manage" : "suppliers.manage");
  return db.transaction(async (tx) => {
    const t = entityType === "customer" ? schema.customers : schema.suppliers;
    const row = await tx.select({ id: t.id }).from(t).where(and(eq(t.id, entityId), eq(t.organizationId, ctx.organizationId)));
    if (!row[0]) throw new NotFoundError();
    return postOpeningBalanceTx(tx, ctx, { entityType, entityId, amount, date });
  });
}
