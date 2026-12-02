import { and, eq } from "drizzle-orm";
import type { Tx } from "@/db";
import { schema } from "@/db";
import { DEFAULT_ROLES, type Permission } from "@/lib/permissions";
import { defaultSettings } from "@/lib/settings-schema";
import { SYSTEM_ACCOUNTS, clearAccountCache } from "../accounting/ledger";
import type { Ctx } from "../core/context";
import { nextNumber } from "../core/numbering";
import { CONFIRMED_MEDICINES, DEFAULT_EXPENSE_CATEGORIES, DEFAULT_PAYMENT_METHODS, DEFAULT_UNITS } from "./catalogue-seed";
import { createMoneyAccountTx } from "../finance/accounts";
import { hashPasswordPlain } from "./password";

/** Create a fully configured organization (idempotent per organization name is NOT assumed; call once). */
export type SetupOptions = {
  name?: string; demo?: boolean; legacyBrand?: boolean;
  /** "starter" = the 39 confirmed poultry medicine names (names only); "empty" = no medicines */
  catalogue?: "starter" | "empty";
  business?: Partial<{ representative: string; phones: string[]; tagline: string; address: string; email: string }>;
};
export async function setupOrganization(tx: Tx, opts: SetupOptions = {}) {
  clearAccountCache();
  const [org] = await tx.insert(schema.organizations).values({ name: opts.name ?? "Lodhran Traders", legacyBrand: !!opts.legacyBrand }).returning();
  const [branch] = await tx.insert(schema.branches).values({ organizationId: org.id, name: "Main Shop", code: "MAIN", isDefault: true }).returning();
  const settings = defaultSettings();
  settings.demo.enabled = !!opts.demo;
  settings.business.name = opts.name ?? settings.business.name;
  Object.assign(settings.business, opts.business ?? {});
  await tx.insert(schema.settings).values({ organizationId: org.id, data: settings });
  for (const r of DEFAULT_ROLES) {
    await tx.insert(schema.roles).values({ organizationId: org.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions, isSystem: true });
  }
  for (const [key, a] of Object.entries(SYSTEM_ACCOUNTS)) {
    await tx.insert(schema.ledgerAccounts).values({ organizationId: org.id, code: a.code, name: a.name, type: a.type, systemKey: key });
  }
  let expCode = 6000;
  for (const c of DEFAULT_EXPENSE_CATEGORIES) {
    const [la] = await tx.insert(schema.ledgerAccounts).values({ organizationId: org.id, code: String(expCode), name: `${c.name} (expense)`, type: "expense" }).returning();
    expCode += 10;
    await tx.insert(schema.expenseCategories).values({ organizationId: org.id, name: c.name, ledgerAccountId: la.id, isFreight: !!c.isFreight });
  }
  for (const u of DEFAULT_UNITS) await tx.insert(schema.units).values({ organizationId: org.id, ...u });
  for (const p of DEFAULT_PAYMENT_METHODS) await tx.insert(schema.paymentMethods).values({ organizationId: org.id, ...p });

  const ctx: Ctx = { organizationId: org.id, branchId: branch.id, userId: null, permissions: new Set(DEFAULT_ROLES[0].permissions as Permission[]) };
  await createMoneyAccountTx(tx, ctx, { name: "Cash in Hand", type: "cash" }, { isDefaultCash: true });

  const walkInCode = await nextNumber(tx, org.id, "customer", settings.documents.prefixes.customer, 4);
  await tx.insert(schema.customers).values({ organizationId: org.id, code: walkInCode, name: "Walk-in Cash Customer", isWalkIn: true, notes: "Cash sales only" });

  const cat = await tx.insert(schema.categories).values({ organizationId: org.id, name: "Poultry Medicines" }).returning();
  for (const name of opts.catalogue === "empty" ? [] : CONFIRMED_MEDICINES) {
    const code = await nextNumber(tx, org.id, "product", settings.documents.prefixes.product, 4);
    await tx.insert(schema.products).values({
      organizationId: org.id, code, name, categoryId: cat[0].id, requiresConfiguration: true,
      description: "Confirmed name from client list. Packaging, units, prices and manufacturer require configuration.",
    });
  }
  return { org, branch, ctx };
}

export async function createUserTx(tx: Tx, organizationId: string, u: { name: string; username: string; password: string; roleKey: string; branchId?: string; mustChangePassword?: boolean }) {
  const role = await tx.query.roles.findFirst({ where: and(eq(schema.roles.organizationId, organizationId), eq(schema.roles.key, u.roleKey)) });
  if (!role) throw new Error(`Role ${u.roleKey} not found`);
  const [user] = await tx.insert(schema.users).values({
    organizationId, branchId: u.branchId ?? null, name: u.name, username: u.username, passwordHash: await hashPasswordPlain(u.password), roleId: role.id,
    mustChangePassword: !!u.mustChangePassword,
  }).returning();
  return user;
}
