import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { settingsSchema } from "@/lib/settings-schema";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";
import { type Ctx, requirePerm } from "./core/context";
import { audit } from "./core/audit";
import { getSettings } from "./core/settings";
import { generatePassword, hashPasswordPlain, passwordProblems } from "./master/password";

// ───────────── Settings ─────────────
export async function updateSettings(ctx: Ctx, patch: Record<string, unknown>) {
  requirePerm(ctx, "settings.manage");
  return db.transaction(async (tx) => {
    const current = await getSettings(tx, ctx.organizationId);
    const merged = settingsSchema.parse(deepMerge(current, patch));
    if (merged.tax.enabled && merged.tax.defaultRatePercent < 0) throw new AppError("Invalid tax rate.");
    await tx.update(schema.settings).set({ data: merged, updatedAt: new Date() }).where(eq(schema.settings.organizationId, ctx.organizationId));
    await audit(tx, ctx, { action: "settings_updated", entity: "settings", entityId: ctx.organizationId, oldValues: current, newValues: merged });
    return merged;
  });
}
function deepMerge(a: unknown, b: unknown): unknown {
  if (Array.isArray(b) || typeof b !== "object" || b === null) return b;
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b)) out[k] = k in out && typeof v === "object" && v !== null && !Array.isArray(v) ? deepMerge(out[k], v) : v;
  return out;
}

export async function saveLookup(ctx: Ctx, kind: "unit" | "expense_category" | "payment_method", input: { name: string; code?: string; allowsFraction?: boolean }) {
  requirePerm(ctx, "settings.manage");
  const name = input.name.trim();
  if (name.length < 2) throw new AppError("Name is required.");
  return db.transaction(async (tx) => {
    if (kind === "unit") {
      const code = (input.code ?? name).trim().slice(0, 20);
      await tx.insert(schema.units).values({ organizationId: ctx.organizationId, code, name, allowsFraction: !!input.allowsFraction });
    } else if (kind === "payment_method") {
      await tx.insert(schema.paymentMethods).values({ organizationId: ctx.organizationId, code: name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30), name });
    } else {
      const [{ n }] = await tx.execute<{ n: number }>(sql`select coalesce(max(code::int),6000)+10 n from ledger_accounts where organization_id=${ctx.organizationId} and type='expense' and system_key is null and code ~ '^[0-9]+$' and code::int between 6000 and 6980`);
      const [la] = await tx.insert(schema.ledgerAccounts).values({ organizationId: ctx.organizationId, code: String(n), name: `${name} (expense)`, type: "expense" }).returning();
      await tx.insert(schema.expenseCategories).values({ organizationId: ctx.organizationId, name, ledgerAccountId: la.id });
    }
    await audit(tx, ctx, { action: `${kind}_created`, entity: kind, newValues: input });
  });
}

// ───────────── Users & roles ─────────────
export const userSchema = z.object({
  name: z.string().trim().min(2).max(80),
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/, "Letters, numbers, dot, dash, underscore"),
  email: z.string().trim().email().optional().or(z.literal("")).transform((v) => v || null),
  roleId: z.string().uuid(),
  active: z.boolean().default(true),
});

export async function createUser(ctx: Ctx, input: z.input<typeof userSchema>) {
  requirePerm(ctx, "users.manage");
  const data = userSchema.parse(input);
  return db.transaction(async (tx) => {
    const role = await tx.query.roles.findFirst({ where: and(eq(schema.roles.id, data.roleId), eq(schema.roles.organizationId, ctx.organizationId)) });
    if (!role) throw new NotFoundError("Role not found.");
    const dup = await tx.query.users.findFirst({ where: sql`lower(${schema.users.username}) = ${data.username.toLowerCase()}` });
    if (dup) throw new AppError("That username is taken.");
    const temp = generatePassword();
    const [u] = await tx.insert(schema.users).values({ organizationId: ctx.organizationId, name: data.name, username: data.username, email: data.email, roleId: role.id, active: data.active, passwordHash: await hashPasswordPlain(temp), mustChangePassword: true }).returning();
    await audit(tx, ctx, { action: "user_created", entity: "user", entityId: u.id, reference: data.username, newValues: { ...data, role: role.key } });
    return { id: u.id, tempPassword: temp };
  });
}

export async function updateUser(ctx: Ctx, id: string, input: z.input<typeof userSchema>) {
  requirePerm(ctx, "users.manage");
  const data = userSchema.parse(input);
  return db.transaction(async (tx) => {
    const old = await tx.query.users.findFirst({ where: and(eq(schema.users.id, id), eq(schema.users.organizationId, ctx.organizationId)) });
    if (!old) throw new NotFoundError();
    const role = await tx.query.roles.findFirst({ where: and(eq(schema.roles.id, data.roleId), eq(schema.roles.organizationId, ctx.organizationId)) });
    if (!role) throw new NotFoundError("Role not found.");
    if (id === ctx.userId && (!data.active || role.key !== "owner")) {
      const owners = await tx.execute<{ n: number }>(sql`select count(*)::int n from users u join roles r on r.id=u.role_id where u.organization_id=${ctx.organizationId} and r.key='owner' and u.active and u.id <> ${id}`);
      if (owners[0].n === 0) throw new AppError("You cannot remove the last active owner (yourself).");
    }
    const dup = await tx.query.users.findFirst({ where: and(sql`lower(${schema.users.username}) = ${data.username.toLowerCase()}`, ne(schema.users.id, id)) });
    if (dup) throw new AppError("That username is taken.");
    await tx.update(schema.users).set({ name: data.name, username: data.username, email: data.email, roleId: role.id, active: data.active, updatedAt: new Date() }).where(eq(schema.users.id, id));
    if (!data.active) await tx.delete(schema.sessions).where(eq(schema.sessions.userId, id));
    await audit(tx, ctx, { action: old.roleId !== role.id ? "user_role_changed" : "user_updated", entity: "user", entityId: id, reference: data.username, oldValues: { name: old.name, username: old.username, roleId: old.roleId, active: old.active }, newValues: data });
  });
}

export async function resetUserPassword(ctx: Ctx, id: string) {
  requirePerm(ctx, "users.manage");
  return db.transaction(async (tx) => {
    const u = await tx.query.users.findFirst({ where: and(eq(schema.users.id, id), eq(schema.users.organizationId, ctx.organizationId)) });
    if (!u) throw new NotFoundError();
    const temp = generatePassword();
    await tx.update(schema.users).set({ passwordHash: await hashPasswordPlain(temp), mustChangePassword: true, updatedAt: new Date() }).where(eq(schema.users.id, id));
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, id));
    await audit(tx, ctx, { action: "password_reset", entity: "user", entityId: id, reference: u.username });
    return { tempPassword: temp };
  });
}

export async function changeOwnPassword(ctx: Ctx, current: string, next: string) {
  if (!ctx.userId) throw new AppError("Not signed in.");
  const problems = passwordProblems(next);
  if (problems.length) throw new AppError(`New password needs ${problems.join(" and ")}.`);
  return db.transaction(async (tx) => {
    const u = await tx.query.users.findFirst({ where: eq(schema.users.id, ctx.userId!) });
    if (!u || !(await bcrypt.compare(current, u.passwordHash))) throw new AppError("Current password is incorrect.");
    await tx.update(schema.users).set({ passwordHash: await hashPasswordPlain(next), mustChangePassword: false, updatedAt: new Date() }).where(eq(schema.users.id, u.id));
    await audit(tx, ctx, { action: "password_changed", entity: "user", entityId: u.id });
  });
}

export async function updateRolePermissions(ctx: Ctx, roleId: string, perms: string[]) {
  requirePerm(ctx, "users.manage");
  const clean = [...new Set(perms)].filter((p): p is Permission => (ALL_PERMISSIONS as string[]).includes(p));
  return db.transaction(async (tx) => {
    const role = await tx.query.roles.findFirst({ where: and(eq(schema.roles.id, roleId), eq(schema.roles.organizationId, ctx.organizationId)) });
    if (!role) throw new NotFoundError();
    if (role.key === "owner") throw new AppError("The Owner role always has every permission.");
    await tx.update(schema.roles).set({ permissions: clean, updatedAt: new Date() }).where(eq(schema.roles.id, roleId));
    await audit(tx, ctx, { action: "role_permissions_changed", entity: "role", entityId: roleId, reference: role.key, oldValues: role.permissions, newValues: clean });
  });
}
