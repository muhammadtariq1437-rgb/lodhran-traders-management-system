/**
 * SaaS safety: one business must never see or change another business's data, and the subscription
 * rules (paid-until, grace, pause) must work. Two businesses are created exactly as the admin panel does.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { resetDatabase } from "../helpers";
import { createBusiness, recordSubscriptionPayment, setBusinessStatus, updateSubscription, listBusinesses } from "@/server/saas/platform";
import { getAccess } from "@/server/saas/access";
import { quickSetupMedicine } from "@/server/master/products";
import { createCustomer } from "@/server/master/parties";
import { postSale, voidSale } from "@/server/sales/sales";
import { postPayment } from "@/server/finance/payments";
import { REPORTS } from "@/server/reports/registry";
import { partyStatement } from "@/server/reports/statements";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";
import { addDays, todayPK } from "@/lib/dates";
import type { Ctx } from "@/server/core/context";
import type { SessionUser } from "@/server/auth";

const admin = { id: "test", username: "tester", name: "Tester" };
type Biz = { ctx: Ctx; session: SessionUser; orgId: string; customerId: string; variantId: string; batchId: string; saleId: string; productId: string };

async function makeBiz(name: string, username: string, medicine: string, customer: string): Promise<Biz> {
  const r = await createBusiness(admin, { businessName: name, ownerName: `${name} Owner`, ownerUsername: username, catalogue: "empty", plan: "basic", billing: "monthly", price: 2500 });
  const branch = (await db.query.branches.findFirst({ where: eq(schema.branches.organizationId, r.organizationId) }))!;
  const user = (await db.query.users.findFirst({ where: eq(schema.users.organizationId, r.organizationId) }))!;
  const ctx: Ctx = { organizationId: r.organizationId, branchId: branch.id, userId: user.id, permissions: new Set(ALL_PERMISSIONS) };
  const session: SessionUser = { userId: user.id, name: user.name, username: user.username, organizationId: r.organizationId, branchId: branch.id, roleKey: "owner", roleName: "Owner", permissions: new Set(ALL_PERMISSIONS as Permission[]), mustChangePassword: false };
  const bottle = (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, r.organizationId), eq(schema.units.code, "bottle")) }))!;
  const m = await quickSetupMedicine(ctx, { name: medicine, unitId: bottle.id, packing: "1 litre", saleRate: 1000, purchaseRate: 700, stockQty: 50, batchNo: `${username}-B1`, expiryDate: "2028-12-31" });
  const batch = (await db.query.batches.findFirst({ where: eq(schema.batches.variantId, m.variantId) }))!;
  const c = await createCustomer(ctx, { name: customer });
  const s = await postSale(ctx, { customerId: c.id, date: todayPK(), saleType: "credit", lines: [{ variantId: m.variantId, unitId: bottle.id, quantity: 5, rate: 1000, allocations: [{ batchId: batch.id, quantity: 5 }] }] });
  return { ctx, session, orgId: r.organizationId, customerId: c.id, variantId: m.variantId, batchId: batch.id, saleId: s.id, productId: m.productId };
}

let A: Biz, B: Biz;
beforeAll(async () => {
  await resetDatabase();
  A = await makeBiz("Alpha Traders", "alpha_owner", "ALPHA TONIC", "Alpha Secret Farm");
  B = await makeBiz("Beta Medicines", "beta_owner", "BETA BOOSTER", "Beta Farm");
}, 120_000);

describe("new business setup", () => {
  it("creates a complete business: owner must change password, own settings name, subscription row", async () => {
    const owner = await db.query.users.findFirst({ where: eq(schema.users.username, "alpha_owner") });
    expect(owner!.mustChangePassword).toBe(true);
    const st = await db.query.settings.findFirst({ where: eq(schema.settings.organizationId, A.orgId) });
    expect((st!.data as { business: { name: string } }).business.name).toBe("Alpha Traders");
    const list = await listBusinesses();
    expect(list.map((b) => b.name).sort()).toEqual(["Alpha Traders", "Beta Medicines"]);
  });
  it("refuses a username that another business already uses", async () => {
    await expect(createBusiness(admin, { businessName: "Copy", ownerName: "X Y", ownerUsername: "ALPHA_OWNER" })).rejects.toThrow(/already used/);
  });
  it("'empty' catalogue starts with no medicines; 'starter' gets the 39 names", async () => {
    const r = await createBusiness(admin, { businessName: "Gamma", ownerName: "G Owner", ownerUsername: "gamma_owner", catalogue: "starter" });
    const n = (await db.select().from(schema.products).where(eq(schema.products.organizationId, r.organizationId))).length;
    expect(n).toBe(39);
  });
});

describe("one business cannot touch another's data", () => {
  it("cannot bill another business's customer", async () => {
    const bottle = (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, B.orgId), eq(schema.units.code, "bottle")) }))!;
    await expect(postSale(B.ctx, { customerId: A.customerId, date: todayPK(), saleType: "credit", lines: [{ variantId: B.variantId, unitId: bottle.id, quantity: 1, rate: 1000, allocations: [{ batchId: B.batchId, quantity: 1 }] }] })).rejects.toThrow();
  });
  it("cannot sell another business's medicine or batch", async () => {
    const bottle = (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, B.orgId), eq(schema.units.code, "bottle")) }))!;
    await expect(postSale(B.ctx, { customerId: B.customerId, date: todayPK(), saleType: "credit", lines: [{ variantId: A.variantId, unitId: bottle.id, quantity: 1, rate: 1000, allocations: [{ batchId: A.batchId, quantity: 1 }] }] })).rejects.toThrow();
    await expect(postSale(B.ctx, { customerId: B.customerId, date: todayPK(), saleType: "credit", lines: [{ variantId: B.variantId, unitId: bottle.id, quantity: 1, rate: 1000, allocations: [{ batchId: A.batchId, quantity: 1 }] }] })).rejects.toThrow();
  });
  it("cannot cancel another business's bill", async () => {
    await expect(voidSale(B.ctx, A.saleId, "trying")).rejects.toThrow();
    expect((await db.query.sales.findFirst({ where: eq(schema.sales.id, A.saleId) }))!.status).toBe("posted");
  });
  it("cannot record a payment for another business's customer or link it to their bill", async () => {
    const cash = (await db.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.organizationId, B.orgId) }))!;
    await expect(postPayment(B.ctx, { kind: "receipt", partyId: A.customerId, date: todayPK(), amount: 100, moneyAccountId: cash.id, method: "cash" } as never)).rejects.toThrow();
    await expect(postPayment(B.ctx, { kind: "receipt", partyId: B.customerId, date: todayPK(), amount: 100, moneyAccountId: cash.id, method: "cash", allocations: [{ documentId: A.saleId, amount: 100 }] } as never)).rejects.toThrow();
  });
  it("cannot change another business's medicine rate", async () => {
    const bottle = (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, B.orgId), eq(schema.units.code, "bottle")) }))!;
    await expect(quickSetupMedicine(B.ctx, { productId: A.productId, unitId: bottle.id, saleRate: 1 })).rejects.toThrow();
  });
  it("another business's customer statement is refused (not found)", async () => {
    await expect(partyStatement(B.orgId, "customer", A.customerId, "1900-01-01", todayPK())).rejects.toThrow(/not found/i);
  });
  it("no report shows another business's names or numbers", async () => {
    const p = { from: "1900-01-01", to: todayPK(), asOf: todayPK() };
    for (const r of REPORTS) {
      const out = JSON.stringify(await r.run(B.session, p));
      expect(out, r.key).not.toMatch(/Alpha Secret Farm|ALPHA TONIC|alpha_owner-B1/);
    }
  });
});

describe("subscription rules", () => {
  it("full access with no end date; warning 7 days before; grace after; read-only after grace", async () => {
    const today = todayPK();
    await updateSubscription(admin, A.orgId, { plan: "basic", billing: "monthly", price: 2500, paidUntil: "", graceDays: 7 });
    expect((await getAccess(A.orgId)).mode).toBe("full");
    await updateSubscription(admin, A.orgId, { plan: "basic", billing: "monthly", price: 2500, paidUntil: addDays(today, 30), graceDays: 7 });
    expect((await getAccess(A.orgId)).mode).toBe("full");
    await updateSubscription(admin, A.orgId, { plan: "basic", billing: "monthly", price: 2500, paidUntil: addDays(today, 3), graceDays: 7 });
    expect((await getAccess(A.orgId)).mode).toBe("warn");
    await updateSubscription(admin, A.orgId, { plan: "basic", billing: "monthly", price: 2500, paidUntil: addDays(today, -3), graceDays: 7 });
    expect((await getAccess(A.orgId)).mode).toBe("warn");
    await updateSubscription(admin, A.orgId, { plan: "basic", billing: "monthly", price: 2500, paidUntil: addDays(today, -10), graceDays: 7 });
    expect((await getAccess(A.orgId)).mode).toBe("readonly");
    expect((await getAccess(B.orgId)).mode).toBe("full"); // the other business is not affected
  });
  it("recording a payment moves paid-until forward (never back) and restores access", async () => {
    const today = todayPK();
    await recordSubscriptionPayment(admin, A.orgId, { amount: 2500, paidOn: today, method: "jazzcash", coversUntil: addDays(today, 30) });
    expect((await getAccess(A.orgId)).mode).toBe("full");
    await recordSubscriptionPayment(admin, A.orgId, { amount: 100, paidOn: today, method: "cash", coversUntil: addDays(today, 5) });
    const sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, A.orgId) });
    expect(sub!.paidUntil).toBe(addDays(today, 30));
  });
  it("pausing makes it read-only; reactivating restores it", async () => {
    await setBusinessStatus(admin, A.orgId, "suspended", "Did not pay");
    expect((await getAccess(A.orgId)).mode).toBe("readonly");
    await setBusinessStatus(admin, A.orgId, "active", "");
    expect((await getAccess(A.orgId)).mode).toBe("full");
  });
});
