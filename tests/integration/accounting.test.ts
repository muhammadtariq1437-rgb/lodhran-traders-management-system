import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { resetDatabase, freshOrg } from "../helpers";
import { createProduct, saveVariant } from "@/server/master/products";
import { createCustomer, createSupplier } from "@/server/master/parties";
import { postPurchase } from "@/server/purchasing/purchases";
import { postSale, computeSale } from "@/server/sales/sales";
import { postPayment } from "@/server/finance/payments";
import { createExpense } from "@/server/finance/expenses";
import { postOpeningBalanceTx } from "@/server/finance/accounts";
import { accountBalanceByKey, customerBalance, moneyAccountBalance, supplierBalance, trialBalance } from "@/server/accounting/ledger";
import { profitAndLoss } from "@/server/reports/pnl";
import { D } from "@/lib/money";
import type { Ctx } from "@/server/core/context";

let owner: Ctx;
let cashId: string;
let pieceUnit: string;

async function setupProduct(ctx: Ctx, name: string, saleRate: number) {
  const p = await createProduct(ctx, { name });
  const v = await saveVariant(ctx, p.id, null, { name: "Default", baseUnitId: pieceUnit, defaultSaleRate: saleRate, conversions: [] });
  return v.id;
}

beforeAll(async () => {
  await resetDatabase();
  const o = await freshOrg();
  owner = o.owner;
  const cash = await db.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.organizationId, owner.organizationId) });
  cashId = cash!.id;
  const u = await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, owner.organizationId), eq(schema.units.code, "piece")) });
  pieceUnit = u!.id;
});

describe("seeded catalogue", () => {
  it("contains exactly the 39 confirmed names, all flagged as requiring configuration", async () => {
    const rows = await db.select().from(schema.products).where(eq(schema.products.organizationId, owner.organizationId));
    expect(rows.length).toBe(39);
    expect(rows.every((r) => r.requiresConfiguration)).toBe(true);
    expect(rows.map((r) => r.name)).toContain("WOXIN-10");
    const variants = await db.select().from(schema.productVariants).where(eq(schema.productVariants.organizationId, owner.organizationId));
    expect(variants.length).toBe(0); // no invented packaging
  });
});

describe("mandatory accounting scenario", () => {
  it("purchase 100@800 credit, sell 30@1000 credit, receive 10,000, pay 20,000, expense 1,500", async () => {
    const today = "2026-11-01";
    // Overdrafts are restricted, so provide opening cash.
    await db.transaction((tx) => postOpeningBalanceTx(tx, owner, { entityType: "money_account", entityId: cashId, amount: 50000, date: "2026-10-31" }));
    const variantId = await setupProduct(owner, "Scenario Medicine", 1000);
    const supplier = await createSupplier(owner, { name: "Scenario Supplier" });
    const customer = await createCustomer(owner, { name: "Scenario Farm" });

    const p = await postPurchase(owner, {
      supplierId: supplier.id, date: today, paymentType: "credit",
      lines: [{ variantId, unitId: pieceUnit, quantity: 100, rate: 800, discount: 0, batchNo: "SC-1", expiryDate: "2028-01-01" }],
    });
    expect(p.total).toBe("80000.00");
    const batch = await db.query.batches.findFirst({ where: eq(schema.batches.variantId, variantId) });

    const s = await postSale(owner, {
      customerId: customer.id, date: today, saleType: "credit",
      lines: [{ variantId, unitId: pieceUnit, quantity: 30, rate: 1000, discount: 0, allocations: [{ batchId: batch!.id, quantity: 30 }] }],
    });
    expect(s.total).toBe("30000.00");
    expect(s.cogs).toBe("24000.00");

    await postPayment(owner, { kind: "receipt", partyId: customer.id, date: today, amount: 10000, method: "cash", moneyAccountId: cashId, allocations: [{ documentId: s.id, amount: 10000 }] });
    await postPayment(owner, { kind: "supplier_payment", partyId: supplier.id, date: today, amount: 20000, method: "cash", moneyAccountId: cashId });
    const rent = await db.query.expenseCategories.findFirst({ where: and(eq(schema.expenseCategories.organizationId, owner.organizationId), eq(schema.expenseCategories.name, "Rent")) });
    await createExpense(owner, { date: today, categoryId: rent!.id, description: "Shop rent", amount: 1500, moneyAccountId: cashId, method: "cash" });

    const pnl = await profitAndLoss(owner, today, today);
    expect(pnl.netSales).toBe("30000.00");
    expect(pnl.cogs).toBe("24000.00");
    expect(pnl.grossProfit).toBe("6000.00");
    expect(pnl.operatingExpenses).toBe("1500.00");
    expect(pnl.netProfit).toBe("4500.00");

    const b2 = await db.query.batches.findFirst({ where: eq(schema.batches.id, batch!.id) });
    expect(b2!.availableQty).toBe("70.000");
    const inv = await accountBalanceByKey(db, owner.organizationId, "INVENTORY");
    expect(inv.net.toFixed(2)).toBe("56000.00");
    expect((await customerBalance(db, owner.organizationId, customer.id)).toFixed(2)).toBe("20000.00");
    expect((await supplierBalance(db, owner.organizationId, supplier.id)).toFixed(2)).toBe("60000.00");
    const cashNow = await moneyAccountBalance(db, cashId);
    expect(cashNow.minus(50000).toFixed(2)).toBe("-11500.00"); // net cash movement
    // Purchase cost recorded
    const purchase = await db.query.purchases.findFirst({ where: eq(schema.purchases.id, p.id) });
    expect(purchase!.total).toBe("80000.00");
  });

  it("every journal entry balances and the trial balance is level", async () => {
    const unbalanced = await db.execute(sql`select entry_id from journal_lines group by entry_id having sum(debit) <> sum(credit)`);
    expect(unbalanced.length).toBe(0);
    const tb = await trialBalance(db, owner.organizationId);
    const dr = tb.reduce((a, r) => a.plus(r.debit), D(0));
    const cr = tb.reduce((a, r) => a.plus(r.credit), D(0));
    expect(dr.eq(cr)).toBe(true);
  });
});

describe("invoice balance math", () => {
  it("previous 150,000 + invoice 85,000 − paid 25,000 = grand 210,000; invoice balance 60,000", () => {
    const c = computeSale({ lines: [{ quantity: 85, rate: 1000, discount: 0 }], invoiceDiscount: 0, taxPercent: 0, paid: 25000, previousBalance: 150000 });
    expect(c.total.toFixed(2)).toBe("85000.00");
    expect(c.invoiceBalance.toFixed(2)).toBe("60000.00");
    expect(c.grandBalance.toFixed(2)).toBe("210000.00");
  });

  it("posts the same figures through the real sale flow with an opening balance of 150,000", async () => {
    const variantId = await setupProduct(owner, "Invoice Test Medicine", 1000);
    const supplier = await createSupplier(owner, { name: "Invoice Supplier" });
    const customer = await createCustomer(owner, { name: "Invoice Farm", openingBalance: 150000, openingBalanceDate: "2026-10-01" });
    await postPurchase(owner, { supplierId: supplier.id, date: "2026-11-02", paymentType: "credit", lines: [{ variantId, unitId: pieceUnit, quantity: 100, rate: 700, batchNo: "IT-1", expiryDate: "2028-06-01" }] });
    const batch = await db.query.batches.findFirst({ where: eq(schema.batches.variantId, variantId) });
    const s = await postSale(owner, {
      customerId: customer.id, date: "2026-11-03", saleType: "partial",
      lines: [{ variantId, unitId: pieceUnit, quantity: 85, rate: 1000, allocations: [{ batchId: batch!.id, quantity: 85 }] }],
      payment: { amount: 25000, moneyAccountId: cashId, method: "cash" },
    });
    expect(s.invoiceBalance).toBe("60000.00");
    expect(s.grandBalance).toBe("210000.00");
    const sale = await db.query.sales.findFirst({ where: eq(schema.sales.id, s.id) });
    expect(sale!.previousBalance).toBe("150000.00");
    expect((await customerBalance(db, owner.organizationId, customer.id)).toFixed(2)).toBe("210000.00");
  });
});

describe("multi-batch costing and historical stability", () => {
  it("costs 10×800 + 5×850 = 12,250 and keeps the snapshot after rate changes", async () => {
    const variantId = await setupProduct(owner, "Multi Batch Medicine", 1200);
    const supplier = await createSupplier(owner, { name: "Batch Supplier" });
    const customer = await createCustomer(owner, { name: "Batch Farm" });
    await postPurchase(owner, { supplierId: supplier.id, date: "2026-11-04", paymentType: "credit", lines: [
      { variantId, unitId: pieceUnit, quantity: 10, rate: 800, batchNo: "MB-A", expiryDate: "2028-01-01" },
      { variantId, unitId: pieceUnit, quantity: 20, rate: 850, batchNo: "MB-B", expiryDate: "2028-03-01" },
    ] });
    const bs = await db.select().from(schema.batches).where(eq(schema.batches.variantId, variantId));
    const a = bs.find((b) => b.batchNo === "MB-A")!, b = bs.find((x) => x.batchNo === "MB-B")!;
    const s = await postSale(owner, {
      customerId: customer.id, date: "2026-11-05", saleType: "credit",
      lines: [{ variantId, unitId: pieceUnit, quantity: 15, rate: 1200, allocations: [{ batchId: a.id, quantity: 10 }, { batchId: b.id, quantity: 5 }] }],
    });
    expect(s.cogs).toBe("12250.00");
    // Change the default price and buy again at a higher cost; the posted invoice must not change.
    const product = await db.query.productVariants.findFirst({ where: eq(schema.productVariants.id, variantId) });
    await saveVariant(owner, product!.productId, variantId, { name: "Default", sku: product!.sku, baseUnitId: pieceUnit, defaultSaleRate: 1500, conversions: [] });
    await postPurchase(owner, { supplierId: supplier.id, date: "2026-11-06", paymentType: "credit", lines: [{ variantId, unitId: pieceUnit, quantity: 5, rate: 999, batchNo: "MB-C", expiryDate: "2028-05-01" }] });
    const sale = await db.query.sales.findFirst({ where: eq(schema.sales.id, s.id) });
    expect(sale!.cogs).toBe("12250.00");
    expect(sale!.total).toBe("18000.00");
    const line = await db.query.saleLines.findFirst({ where: eq(schema.saleLines.saleId, s.id) });
    expect(line!.rate).toBe("1200.0000");
  });
});
