import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";

export async function financeLookups(organizationId: string) {
  const [categories, accounts, methods] = await Promise.all([
    db.select({ id: schema.expenseCategories.id, name: schema.expenseCategories.name }).from(schema.expenseCategories).where(and(eq(schema.expenseCategories.organizationId, organizationId), eq(schema.expenseCategories.active, true))),
    db.select({ id: schema.moneyAccounts.id, name: schema.moneyAccounts.name, isDefault: schema.moneyAccounts.isDefaultCash }).from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, organizationId), eq(schema.moneyAccounts.status, "active"))),
    db.select({ code: schema.paymentMethods.code, name: schema.paymentMethods.name }).from(schema.paymentMethods).where(and(eq(schema.paymentMethods.organizationId, organizationId), eq(schema.paymentMethods.active, true))),
  ]);
  return { categories, accounts, methods };
}
