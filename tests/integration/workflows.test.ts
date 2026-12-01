import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { resetDatabase, freshOrg } from "../helpers";
import { createProduct, saveVariant, postOpeningStock } from "@/server/master/products";
import { createCustomer, createSupplier } from "@/server/master/parties";
import { postPurchase, postPurchaseReturn, voidPurchase, correctPurchase } from "@/server/purchasing/purchases";
import { postSale, postSaleReturn, voidSale, correctSale } from "@/server/sales/sales";
import { postPayment, voidPayment } from "@/server/finance/payments";
import { createExpense, voidExpense } from "@/server/finance/expenses";
import { postEquity, postTransfer, createMoneyAccount } from "@/server/finance/accounts";
import { postAdjustment, reconcileException } from "@/server/inventory/stock";
import { accountBalanceByKey, customerBalance, moneyAccountBalance, supplierBalance } from "@/server/accounting/ledger";
import { profitAndLoss } from "@/server/reports/pnl";
import { updateSettings } from "@/server/admin";
import { previewImport, commitImport } from "@/server/imports";
import { seedDemoData, resetDemo } from "@/server/demo/demo";
import { safeCell } from "@/server/reports/excel";
import { allocate, D } from "@/lib/money";
import type { Ctx } from "@/server/core/context";

let owner: Ctx, salesRole: Ctx, readonly: Ctx;
let cash: string, piece: string, carton: string;
const T = "2026-11-10";

async function product(name: string, sale = 100, conv: { unitId: string; factor: number }[] = []) {
  const p = await createProduct(owner, { name });
  return (await saveVariant(owner, p.id, null, { name: "Std", baseUnitId: piece, defaultSaleRate: sale, conversions: conv })).id;
}
async function buy(variantId: string, qty: number, rate: number, batchNo: string, expiry = "2028-12-31", supplierId?: string) {
  const sup = supplierId ?? (await createSupplier(owner, { name: `Sup ${batchNo}` })).id;
  const p = await postPurchase(owner, { supplierId: sup, date: T, paymentType: "credit", lines: [{ variantId, unitId: piece, quantity: qty, rate, batchNo, expiryDate: expiry }] });
  const b = await db.query.batches.findFirst({ where: and(eq(schema.batches.variantId, variantId), eq(schema.batches.purchaseId, p.id)) });
  return { purchase: p, batch: b!, supplierId: sup };
}
const allocsOf = async (saleId: string) => db.select().from(schema.saleAllocations).where(sql`${schema.saleAllocations.saleLineId} in (select id from sale_lines where sale_id=${saleId})`);
const unbalanced = async () => (await db.execute(sql`select entry_id from journal_lines group by entry_id having sum(debit)<>sum(credit)`)).length;

beforeAll(async () => {
  await resetDatabase();
  const o = await freshOrg();
  owner = o.owner; salesRole = o.roleCtx("sales"); readonly = o.roleCtx("readonly");
  cash = (await db.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.organizationId, owner.organizationId) }))!.id;
  piece = (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, owner.organizationId), eq(schema.units.code, "piece")) }))!.id;
  carton = (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, owner.organizationId), eq(schema.units.code, "carton")) }))!.id;
  await postEquity(owner, { type: "capital", date: "2026-11-01", moneyAccountId: cash, amount: 500000, reason: "test capital" });
});

describe("inventory safety", () => {
  it("blocks normal users from overselling and allows authorized override with reason + exception", async () => {
    const v = await product("Oversell Med", 100);
    const { batch } = await buy(v, 5, 60, "OV-1");
    const c = await createCustomer(owner, { name: "Ov Farm" });
    await expect(postSale(salesRole, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 8, rate: 100, allocations: [{ batchId: batch.id, quantity: 8 }] }] })).rejects.toThrow(/only 5/);
    await expect(postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 8, rate: 100, allocations: [{ batchId: batch.id, quantity: 5 }, { batchId: null, quantity: 3 }] }] })).rejects.toThrow(/reason/);
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "credit", stockOverrideReason: "Physical stock arrived, bill pending",
      lines: [{ variantId: v, unitId: piece, quantity: 8, rate: 100, allocations: [{ batchId: batch.id, quantity: 5 }, { batchId: null, quantity: 3 }] }] });
    expect(s.cogs).toBe("300.00"); // known cost for the 5; the 3 are provisional, never invented
    const sale = await db.query.sales.findFirst({ where: eq(schema.sales.id, s.id) });
    expect(sale!.hasProvisionalCost).toBe(true);
    const ex = await db.query.stockExceptions.findFirst({ where: eq(schema.stockExceptions.saleId, s.id) });
    expect(ex!.status).toBe("open");
    // Reconcile when stock arrives: COGS posted at the real batch cost.
    const { batch: b2 } = await buy(v, 10, 70, "OV-2");
    await reconcileException(owner, { exceptionId: ex!.id, batchId: b2.id, notes: "Taken from OV-2", date: T });
    const after = await db.query.sales.findFirst({ where: eq(schema.sales.id, s.id) });
    expect(after!.cogs).toBe("510.00");
    expect(after!.hasProvisionalCost).toBe(false);
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, b2.id) }))!.availableQty).toBe("7.000");
  });

  it("never sells expired stock, even with override permission", async () => {
    const v = await product("Expiry Med", 100);
    await buy(v, 10, 50, "EX-1", "2026-11-20");
    const b = await db.query.batches.findFirst({ where: eq(schema.batches.variantId, v) });
    const c = await createCustomer(owner, { name: "Exp Farm" });
    await expect(postSale(owner, { customerId: c.id, date: "2026-11-25", saleType: "credit", stockOverrideReason: "try",
      lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 100, allocations: [{ batchId: b!.id, quantity: 1 }] }] })).rejects.toThrow(/expired/i);
    await expect(postPurchase(owner, { supplierId: b!.supplierId!, date: "2026-11-25", paymentType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 1, batchNo: "EX-OLD", expiryDate: "2026-11-01" }] })).rejects.toThrow(/expiry/i);
  });

  it("blocks quarantined batches and supports quarantine → release", async () => {
    const v = await product("Quarantine Med", 100);
    const { batch } = await buy(v, 4, 50, "Q-1");
    const c = await createCustomer(owner, { name: "Q Farm" });
    await postAdjustment(owner, { date: T, type: "quarantine", reason: "Label check", lines: [{ batchId: batch.id, quantity: 4 }] });
    await expect(postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 100, allocations: [{ batchId: batch.id, quantity: 1 }] }] })).rejects.toThrow(/quarantined/);
    await postAdjustment(owner, { date: T, type: "release", reason: "Labels OK", lines: [{ batchId: batch.id, quantity: 4 }] });
    await expect(postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 100, allocations: [{ batchId: batch.id, quantity: 1 }] }] })).resolves.toBeTruthy();
  });

  it("damage write-off reduces inventory and is a P&L loss", async () => {
    const v = await product("Damage Med", 100);
    const { batch } = await buy(v, 10, 40, "DM-1");
    const before = await accountBalanceByKey(db, owner.organizationId, "INVENTORY_LOSS");
    await postAdjustment(owner, { date: T, type: "damage", reason: "Broken bottles", lines: [{ batchId: batch.id, quantity: 2 }] });
    const after = await accountBalanceByKey(db, owner.organizationId, "INVENTORY_LOSS");
    expect(after.net.minus(before.net).toFixed(2)).toBe("80.00");
  });
});

describe("concurrency and idempotency", () => {
  it("two simultaneous sales cannot oversell the same batch", async () => {
    const v = await product("Race Med", 100);
    const { batch } = await buy(v, 5, 50, "RC-1");
    const c = await createCustomer(owner, { name: "Race Farm" });
    const sale = () => postSale(salesRole, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 4, rate: 100, allocations: [{ batchId: batch.id, quantity: 4 }] }] });
    const results = await Promise.allSettled([sale(), sale()]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, batch.id) }))!.availableQty).toBe("1.000");
  });

  it("re-submitting the same sale (double click) posts it only once", async () => {
    const v = await product("Idem Med", 100);
    const { batch } = await buy(v, 10, 50, "ID-1");
    const c = await createCustomer(owner, { name: "Idem Farm" });
    const input = { idempotencyKey: "idem-test-1", customerId: c.id, date: T, saleType: "credit" as const, lines: [{ variantId: v, unitId: piece, quantity: 2, rate: 100, allocations: [{ batchId: batch.id, quantity: 2 }] }] };
    const [a, b] = await Promise.all([postSale(owner, input), postSale(owner, input)]);
    expect(a.id).toBe(b.id);
    expect((await db.select().from(schema.sales).where(eq(schema.sales.customerId, c.id))).length).toBe(1);
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, batch.id) }))!.availableQty).toBe("8.000");
  });

  it("document numbers stay unique under concurrent posting", async () => {
    const c = await createCustomer(owner, { name: "Num Farm" });
    const rs = await Promise.all(Array.from({ length: 6 }, () => postPayment(owner, { kind: "receipt", partyId: c.id, date: T, amount: 10, method: "cash", moneyAccountId: cash })));
    expect(new Set(rs.map((r) => r.number)).size).toBe(6);
  });
});

describe("returns", () => {
  it("sales return at original price/discount restores stock and reverses revenue and COGS", async () => {
    const v = await product("Return Med", 200);
    const { batch } = await buy(v, 10, 120, "RT-1");
    const c = await createCustomer(owner, { name: "Return Farm" });
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "credit", invoiceDiscount: 100, lines: [{ variantId: v, unitId: piece, quantity: 5, rate: 200, discount: 0, allocations: [{ batchId: batch.id, quantity: 5 }] }] });
    expect(s.total).toBe("900.00");
    const [a] = await allocsOf(s.id);
    const r = await postSaleReturn(owner, { saleId: s.id, date: T, reason: "unopened", settlement: "adjust_balance", lines: [{ allocationId: a.id, quantity: 2, disposition: "sellable" }] });
    expect(r.total).toBe("360.00"); // 2/5 of 1000 gross, 2/5 of 100 discount
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, batch.id) }))!.availableQty).toBe("7.000");
    expect((await customerBalance(db, owner.organizationId, c.id)).toFixed(2)).toBe("540.00");
    await expect(postSaleReturn(owner, { saleId: s.id, date: T, reason: "too many", settlement: "adjust_balance", lines: [{ allocationId: a.id, quantity: 4, disposition: "sellable" }] })).rejects.toThrow(/more than sold/);
  });

  it("damaged customer return is written off, refund pays out cash", async () => {
    const v = await product("Return Dmg Med", 100);
    const { batch } = await buy(v, 5, 60, "RD-1");
    const c = await createCustomer(owner, { name: "Dmg Farm" });
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "cash", lines: [{ variantId: v, unitId: piece, quantity: 2, rate: 100, allocations: [{ batchId: batch.id, quantity: 2 }] }], payment: { amount: 200, moneyAccountId: cash, method: "cash" } });
    const [a] = await allocsOf(s.id);
    const cashBefore = await moneyAccountBalance(db, cash);
    await postSaleReturn(owner, { saleId: s.id, date: T, reason: "leaking", settlement: "refund", refundAccountId: cash, lines: [{ allocationId: a.id, quantity: 1, disposition: "damaged" }] });
    expect(cashBefore.minus(await moneyAccountBalance(db, cash)).toFixed(2)).toBe("100.00");
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, batch.id) }))!.availableQty).toBe("3.000");
    expect((await customerBalance(db, owner.organizationId, c.id)).toFixed(2)).toBe("0.00");
  });

  it("purchase return reduces payable and stock; cannot exceed available or purchased", async () => {
    const v = await product("PR Med", 100);
    const { purchase, batch, supplierId } = await buy(v, 10, 50, "PR-1");
    const line = await db.query.purchaseLines.findFirst({ where: eq(schema.purchaseLines.purchaseId, purchase.id) });
    await postPurchaseReturn(owner, { purchaseId: purchase.id, date: T, reason: "short expiry", settlement: "adjust_payable", lines: [{ purchaseLineId: line!.id, quantity: 4 }] });
    expect((await supplierBalance(db, owner.organizationId, supplierId)).toFixed(2)).toBe("300.00");
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, batch.id) }))!.availableQty).toBe("6.000");
    await expect(postPurchaseReturn(owner, { purchaseId: purchase.id, date: T, reason: "x", settlement: "adjust_payable", lines: [{ purchaseLineId: line!.id, quantity: 7 }] })).rejects.toThrow();
  });
});

describe("corrections and voids", () => {
  it("voiding a sale reverses everything and keeps the original; correction posts a replacement atomically", async () => {
    const v = await product("Void Med", 100);
    const { batch } = await buy(v, 10, 50, "VD-1");
    const c = await createCustomer(owner, { name: "Void Farm" });
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "partial", lines: [{ variantId: v, unitId: piece, quantity: 3, rate: 100, allocations: [{ batchId: batch.id, quantity: 3 }] }], payment: { amount: 100, moneyAccountId: cash, method: "cash" } });
    await expect(voidSale(salesRole, s.id, "nope")).rejects.toThrow(/permission/);
    const corrected = await correctSale(owner, s.id, "Wrong quantity", { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 2, rate: 100, allocations: [{ batchId: batch.id, quantity: 2 }] }] });
    const orig = await db.query.sales.findFirst({ where: eq(schema.sales.id, s.id) });
    expect(orig!.status).toBe("corrected");
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.id, batch.id) }))!.availableQty).toBe("8.000");
    expect((await customerBalance(db, owner.organizationId, c.id)).toFixed(2)).toBe("200.00");
    const rev = await db.query.documentRevisions.findFirst({ where: eq(schema.documentRevisions.originalId, s.id) });
    expect(rev!.replacementId).toBe(corrected.id);
    expect(await unbalanced()).toBe(0);
  });

  it("blocks voiding a purchase whose batch has been sold", async () => {
    const v = await product("Block Med", 100);
    const { purchase, batch } = await buy(v, 5, 50, "BL-1");
    const c = await createCustomer(owner, { name: "Block Farm" });
    await postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 100, allocations: [{ batchId: batch.id, quantity: 1 }] }] });
    await expect(voidPurchase(owner, purchase.id, "mistake")).rejects.toThrow(/sold|reconcile/i);
  });

  it("purchase correction replaces an untouched purchase; expense and payment voids reverse their journals", async () => {
    const v = await product("Fix Med", 100);
    const { purchase, supplierId } = await buy(v, 5, 50, "FX-1");
    const r = await correctPurchase(owner, purchase.id, "rate typo", { supplierId, date: T, paymentType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 5, rate: 55, batchNo: "FX-1", expiryDate: "2028-12-31" }] });
    expect(r.total).toBe("275.00");
    expect((await supplierBalance(db, owner.organizationId, supplierId)).toFixed(2)).toBe("275.00");
    const cat = await db.query.expenseCategories.findFirst({ where: eq(schema.expenseCategories.organizationId, owner.organizationId) });
    const before = await moneyAccountBalance(db, cash);
    const e = await createExpense(owner, { date: T, categoryId: cat!.id, description: "test", amount: 500, moneyAccountId: cash, method: "cash" });
    await voidExpense(owner, e.id, "duplicate entry");
    expect((await moneyAccountBalance(db, cash)).toFixed(2)).toBe(before.toFixed(2));
    const p = await postPayment(owner, { kind: "supplier_payment", partyId: supplierId, date: T, amount: 75, method: "cash", moneyAccountId: cash });
    await voidPayment(owner, p.id, "wrong supplier");
    expect((await supplierBalance(db, owner.organizationId, supplierId)).toFixed(2)).toBe("275.00");
  });
});

describe("payments, advances and cash", () => {
  it("overpayment becomes a customer advance; allocation cannot exceed outstanding", async () => {
    const v = await product("Adv Med", 100);
    const { batch } = await buy(v, 5, 50, "AD-1");
    const c = await createCustomer(owner, { name: "Adv Farm" });
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 2, rate: 100, allocations: [{ batchId: batch.id, quantity: 2 }] }] });
    await expect(postPayment(owner, { kind: "receipt", partyId: c.id, date: T, amount: 500, method: "cash", moneyAccountId: cash, allocations: [{ documentId: s.id, amount: 300 }] })).rejects.toThrow(/is more than/);
    await postPayment(owner, { kind: "receipt", partyId: c.id, date: T, amount: 500, method: "cash", moneyAccountId: cash, allocations: [{ documentId: s.id, amount: 200 }] });
    expect((await customerBalance(db, owner.organizationId, c.id)).toFixed(2)).toBe("-300.00");
    await expect(postPayment(salesRole, { kind: "supplier_payment", partyId: (await createSupplier(owner, { name: "X Sup" })).id, date: T, amount: 1, method: "cash", moneyAccountId: cash })).rejects.toThrow(/permission/);
  });

  it("blocks overdrawing cash; transfers and capital are not revenue or expense", async () => {
    const bank = await createMoneyAccount(owner, { name: "Test Bank", type: "bank", openingBalance: 1000, openingDate: T });
    const cat = await db.query.expenseCategories.findFirst({ where: eq(schema.expenseCategories.organizationId, owner.organizationId) });
    await expect(createExpense(owner, { date: T, categoryId: cat!.id, description: "too much", amount: 5000, moneyAccountId: bank.id, method: "cash" })).rejects.toThrow(/Not enough money/);
    const pnlBefore = await profitAndLoss(owner, T, T);
    await postTransfer(owner, { date: T, fromAccountId: cash, toAccountId: bank.id, amount: 2500 });
    await postEquity(owner, { type: "drawing", date: T, moneyAccountId: bank.id, amount: 100, reason: "owner" });
    const pnlAfter = await profitAndLoss(owner, T, T);
    expect(pnlAfter.netProfit).toBe(pnlBefore.netProfit);
    expect((await moneyAccountBalance(db, bank.id)).toFixed(2)).toBe("3400.00");
  });
});

describe("units, discounts, tax and freight", () => {
  it("converts carton quantities to base units for stock and cost", async () => {
    const v = await product("Carton Med", 100, [{ unitId: carton, factor: 12 }]);
    const sup = await createSupplier(owner, { name: "Carton Sup" });
    await postPurchase(owner, { supplierId: sup.id, date: T, paymentType: "credit", lines: [{ variantId: v, unitId: carton, quantity: 2, rate: 960, batchNo: "CT-1", expiryDate: "2028-12-31" }] });
    const b = await db.query.batches.findFirst({ where: eq(schema.batches.variantId, v) });
    expect(b!.availableQty).toBe("24.000");
    expect(b!.unitCost).toBe("80.0000");
    const c = await createCustomer(owner, { name: "Carton Farm" });
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: carton, quantity: 1, rate: 1200, allocations: [{ batchId: b!.id, quantity: 1 }] }] });
    expect(s.cogs).toBe("960.00");
    await expect(postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1.5, rate: 100, priceOverrideReason: null, allocations: [{ batchId: b!.id, quantity: 1.5 }] }] })).rejects.toThrow(/whole numbers/);
  });

  it("capitalized freight raises batch cost; expensed freight is an expense — never both", async () => {
    const v1 = await product("Freight Cap Med", 100);
    const v2 = await product("Freight Exp Med", 100);
    const sup = await createSupplier(owner, { name: "Freight Sup" });
    await postPurchase(owner, { supplierId: sup.id, date: T, paymentType: "credit", freight: 100, freightTreatment: "capitalize", freightAccountId: cash, lines: [{ variantId: v1, unitId: piece, quantity: 10, rate: 50, batchNo: "FC-1", expiryDate: "2028-12-31" }] });
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.variantId, v1) }))!.unitCost).toBe("60.0000");
    const expBefore = await db.select().from(schema.expenses).where(eq(schema.expenses.organizationId, owner.organizationId));
    await postPurchase(owner, { supplierId: sup.id, date: T, paymentType: "credit", freight: 100, freightTreatment: "expense", freightAccountId: cash, lines: [{ variantId: v2, unitId: piece, quantity: 10, rate: 50, batchNo: "FE-1", expiryDate: "2028-12-31" }] });
    expect((await db.query.batches.findFirst({ where: eq(schema.batches.variantId, v2) }))!.unitCost).toBe("50.0000");
    const expAfter = await db.select().from(schema.expenses).where(eq(schema.expenses.organizationId, owner.organizationId));
    expect(expAfter.length - expBefore.length).toBe(1);
  });

  it("tax is rejected while disabled and posted to a liability (not revenue) when enabled", async () => {
    const v = await product("Tax Med", 100);
    const { batch } = await buy(v, 10, 50, "TX-1");
    const c = await createCustomer(owner, { name: "Tax Farm" });
    const line = [{ variantId: v, unitId: piece, quantity: 10, rate: 100, allocations: [{ batchId: batch.id, quantity: 1 }] }];
    line[0].quantity = 1;
    await expect(postSale(owner, { customerId: c.id, date: T, saleType: "credit", taxPercent: 10, lines: line })).rejects.toThrow(/disabled/);
    await updateSettings(owner, { tax: { enabled: true, label: "GST", defaultRatePercent: 10 } });
    const taxBefore = await accountBalanceByKey(db, owner.organizationId, "TAX_PAYABLE");
    const s = await postSale(owner, { customerId: c.id, date: T, saleType: "credit", taxPercent: 10, lines: line });
    expect(s.total).toBe("110.00");
    const taxAfter = await accountBalanceByKey(db, owner.organizationId, "TAX_PAYABLE");
    expect(taxBefore.net.minus(taxAfter.net).toFixed(2)).toBe("10.00");
    await updateSettings(owner, { tax: { enabled: false } });
  });

  it("allocates invoice discounts exactly to the paisa", () => {
    const parts = allocate(100, [1, 1, 1]);
    expect(parts.map((p) => p.toFixed(2))).toEqual(["33.34", "33.33", "33.33"]);
    expect(parts.reduce((a, p) => a.plus(p), D(0)).toFixed(2)).toBe("100.00");
  });
});

describe("permissions", () => {
  it("restricts profit and cost services from sales and read-only roles", async () => {
    await expect(profitAndLoss(salesRole, T, T)).rejects.toThrow(/permission/);
    await expect(profitAndLoss(readonly, T, T)).rejects.toThrow(/permission/);
    expect(salesRole.permissions.has("costs.view")).toBe(false);
    await expect(createCustomer(readonly, { name: "Nope" })).rejects.toThrow(/permission/);
    await expect(postAdjustment(salesRole, { date: T, type: "damage", reason: "x x x", lines: [{ batchId: "00000000-0000-0000-0000-000000000000", quantity: 1 }] })).rejects.toThrow(/permission/);
  });
  it("prevents price overrides without permission", async () => {
    const v = await product("Price Med", 100);
    const { batch } = await buy(v, 5, 50, "PZ-1");
    const c = await createCustomer(owner, { name: "Price Farm" });
    await expect(postSale(salesRole, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 80, priceOverrideReason: "friend", allocations: [{ batchId: batch.id, quantity: 1 }] }] })).rejects.toThrow(/not allowed/);
    await expect(postSale(owner, { customerId: c.id, date: T, saleType: "credit", lines: [{ variantId: v, unitId: piece, quantity: 1, rate: 80, priceOverrideReason: "loyal customer", allocations: [{ batchId: batch.id, quantity: 1 }] }] })).resolves.toBeTruthy();
    const log = await db.execute(sql`select 1 from audit_logs where action='sale_posted' and new_values::text like '%loyal customer%'`);
    expect(log.length).toBe(1);
  });
  it("audit logs cannot be altered", async () => {
    const cause = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return String((e as { cause?: Error }).cause?.message ?? (e as Error).message); } };
    expect(await cause(db.execute(sql`update audit_logs set reason='tampered' where id=(select min(id) from audit_logs)`))).toMatch(/append-only/);
    expect(await cause(db.execute(sql`delete from audit_logs`))).toMatch(/append-only/);
  });
});

describe("opening balances and stock", () => {
  it("opening balances hit Opening Equity, not revenue or expense", async () => {
    const pnlBefore = await profitAndLoss(owner, "2026-01-01", "2026-12-31");
    await createCustomer(owner, { name: "Opening Farm", openingBalance: 7000, openingBalanceDate: T });
    await createSupplier(owner, { name: "Opening Sup", openingBalance: 3000, openingBalanceDate: T });
    const v = await product("Opening Stock Med", 100);
    await postOpeningStock(owner, { variantId: v, batchNo: "OS-1", quantity: 10, unitCost: 45, date: T, expiryDate: "2028-01-01" });
    await postOpeningStock(owner, { variantId: v, batchNo: "OS-2", quantity: 5, unitCost: null, date: T, expiryDate: "2028-01-01" });
    const pnlAfter = await profitAndLoss(owner, "2026-01-01", "2026-12-31");
    expect(pnlAfter.netProfit).toBe(pnlBefore.netProfit);
    const prov = await db.query.batches.findFirst({ where: and(eq(schema.batches.variantId, v), eq(schema.batches.batchNo, "OS-2")) });
    expect(prov!.unitCost).toBeNull();
    expect(prov!.costProvisional).toBe(true);
  });
});

describe("imports and exports", () => {
  it("previews with row errors and duplicates, then commits only valid rows", async () => {
    await createCustomer(owner, { name: "Existing Import Farm" });
    const rows = [
      { name: "Import Farm 1", farm_name: "", phone: "0300-1234567", whatsapp: "", city: "Lodhran", address: "", payment_terms_days: "15", credit_limit: "", opening_balance: "1000", opening_date: "2026-11-01" },
      { name: "Existing Import Farm", farm_name: "", phone: "", whatsapp: "", city: "", address: "", payment_terms_days: "", credit_limit: "", opening_balance: "", opening_date: "" },
      { name: "X", farm_name: "", phone: "", whatsapp: "", city: "", address: "", payment_terms_days: "abc", credit_limit: "", opening_balance: "", opening_date: "" },
    ];
    const p = await previewImport(owner, "customers", "c.csv", rows);
    expect(p.valid).toBe(1); expect(p.duplicates).toBe(1); expect(p.invalid).toBe(1);
    await commitImport(owner, p.jobId);
    const c = await db.query.customers.findFirst({ where: eq(schema.customers.name, "Import Farm 1") });
    expect((await customerBalance(db, owner.organizationId, c!.id)).toFixed(2)).toBe("1000.00");
    await expect(commitImport(owner, p.jobId)).rejects.toThrow(/already/);
  });
  it("neutralises spreadsheet formula injection", () => {
    expect(safeCell("=HYPERLINK(\"x\")")).toBe("'=HYPERLINK(\"x\")");
    expect(safeCell("+92300")).toBe("'+92300");
    expect(safeCell("Normal")).toBe("Normal");
    expect(safeCell(12)).toBe(12);
  });
});

describe("demo data isolation", () => {
  it("seeds a balanced fictional demo and reset preserves the 39-name catalogue", async () => {
    const o = await freshOrg("Demo Org");
    await db.update(schema.settings).set({ data: sql`jsonb_set(data, '{demo,enabled}', 'true')` }).where(eq(schema.settings.organizationId, o.owner.organizationId));
    await seedDemoData(o.owner);
    expect(await unbalanced()).toBe(0);
    const demoProducts = await db.select().from(schema.products).where(and(eq(schema.products.organizationId, o.owner.organizationId), eq(schema.products.isDemo, true)));
    expect(demoProducts.every((p) => p.name.startsWith("Demo "))).toBe(true);
    await resetDemo(o.owner);
    const all = await db.select().from(schema.products).where(eq(schema.products.organizationId, o.owner.organizationId));
    expect(all.filter((p) => !p.isDemo).length).toBe(39);
    // first org untouched
    const firstOrgSales = await db.select().from(schema.sales).where(eq(schema.sales.organizationId, owner.organizationId));
    expect(firstOrgSales.length).toBeGreaterThan(5);
    expect(await unbalanced()).toBe(0);
  });
});
