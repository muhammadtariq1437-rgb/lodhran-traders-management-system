import { and, eq, sql } from "drizzle-orm";
import { CONFIRMED_MEDICINES } from "../master/catalogue-seed";
import { db, schema, type Tx } from "@/db";
import { AppError } from "@/lib/errors";
import { addDays, todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { clearAccountCache } from "../accounting/ledger";
import { createProduct, saveVariant } from "../master/products";
import { createCustomer, createSupplier } from "../master/parties";
import { postPurchase, postPurchaseReturn } from "../purchasing/purchases";
import { postSale, postSaleReturn } from "../sales/sales";
import { postPayment } from "../finance/payments";
import { createExpense } from "../finance/expenses";
import { createMoneyAccount, postEquity, postTransfer } from "../finance/accounts";
import { postAdjustment } from "../inventory/stock";

/**
 * Clearly fictional demonstration data. Every amount shown in the app is derived from these posted records.
 * Names are prefixed "Demo" so they can never be mistaken for real medicines, farms or suppliers.
 */
export async function seedDemoData(ctx: Ctx) {
  const t = todayPK();
  const d = (n: number) => addDays(t, n);
  const orgId = ctx.organizationId;
  const unit = async (code: string) => (await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, orgId), eq(schema.units.code, code)) }))!.id;
  const bottle = await unit("bottle"), carton = await unit("carton"), packet = await unit("packet"), box = await unit("box");
  const cash = (await db.query.moneyAccounts.findFirst({ where: and(eq(schema.moneyAccounts.organizationId, orgId), eq(schema.moneyAccounts.isDefaultCash, true)) }))!;
  const opt = { isDemo: true };

  // Accounts: opening cash via owner capital, a bank and a mobile wallet.
  await postEquity(ctx, { type: "capital", date: d(-75), moneyAccountId: cash.id, amount: 300000, reason: "Demo opening capital" });
  const bank = await createMoneyAccount(ctx, { name: "Demo Bank Account", type: "bank", bankName: "Demo Bank (fictional)", maskedIdentifier: "****0000", openingBalance: 150000, openingDate: d(-75) });
  const wallet = await createMoneyAccount(ctx, { name: "Demo Mobile Wallet", type: "wallet", maskedIdentifier: "****1111" });
  await postTransfer(ctx, { date: d(-60), fromAccountId: cash.id, toAccountId: wallet.id, amount: 15000, notes: "Demo float" });

  // Products (fictional)
  const mk = async (name: string, variants: { name: string; base: string; conv?: { unitId: string; factor: number }[]; buy: number; sell: number; min?: number; reorder: number }[]) => {
    const p = await createProduct(ctx, { name, categoryName: "Demo (fictional)", manufacturerName: "Demo Manufacturer (fictional)", description: "Fictional demonstration product — not a real medicine." }, opt);
    const ids: string[] = [];
    for (const v of variants) {
      const r = await saveVariant(ctx, p.id, null, { name: v.name, baseUnitId: v.base, defaultPurchaseRate: v.buy, defaultSaleRate: v.sell, minimumSaleRate: v.min ?? null, reorderLevel: v.reorder, conversions: v.conv ?? [] }, opt);
      ids.push(r.id);
    }
    return ids;
  };
  const [aSmall, aLarge] = await mk("Demo Poultry Product A", [
    { name: "Demo 500 ml bottle", base: bottle, conv: [{ unitId: carton, factor: 12 }], buy: 800, sell: 1000, min: 900, reorder: 10 },
    { name: "Demo 1 L bottle", base: bottle, buy: 1500, sell: 1850, reorder: 5 },
  ]);
  const [bPack] = await mk("Demo Poultry Product B", [{ name: "Demo 100 g packet", base: packet, conv: [{ unitId: box, factor: 10 }], buy: 350, sell: 450, reorder: 20 }]);
  const [cBottle] = await mk("Demo Poultry Product C", [{ name: "Demo 250 ml bottle", base: bottle, buy: 600, sell: 780, reorder: 8 }]);

  // Parties
  const supplier = await createSupplier(ctx, { name: "Demo Medicine Supplier A", city: "Demo City", phone: "0300-0000000", notes: "Fictional supplier", openingBalance: 40000, openingBalanceDate: d(-75), paymentTermsDays: 30 }, opt);
  const farmA = await createCustomer(ctx, { name: "Demo Poultry Farm A", farmName: "Demo Farm A (fictional)", city: "Demo City", phone: "0300-1111111", whatsapp: "0300-1111111", creditLimit: 500000, paymentTermsDays: 15, openingBalance: 25000, openingBalanceDate: d(-75) }, opt);
  const farmB = await createCustomer(ctx, { name: "Demo Poultry Farm B", farmName: "Demo Farm B (fictional)", city: "Demo Town", phone: "0300-2222222", paymentTermsDays: 30, openingBalance: -5000, openingBalanceDate: d(-75), notes: "Opening advance of Rs 5,000" }, opt);
  const walkIn = (await db.query.customers.findFirst({ where: and(eq(schema.customers.organizationId, orgId), eq(schema.customers.isWalkIn, true)) }))!;

  // Purchases: credit, partial with capitalized bilty, cash with expensed freight.
  const p1 = await postPurchase(ctx, {
    supplierId: supplier.id, date: d(-60), supplierInvoiceNo: "DEMO-SUP-101", paymentType: "credit",
    lines: [
      { variantId: aSmall, unitId: bottle, quantity: 100, rate: 800, batchNo: "DEMO-A1", expiryDate: d(400), mfgDate: d(-200) },
      { variantId: bPack, unitId: packet, quantity: 200, rate: 350, batchNo: "DEMO-B1", expiryDate: d(25) },
    ],
  }, opt);
  await postPurchase(ctx, {
    supplierId: supplier.id, date: d(-40), supplierInvoiceNo: "DEMO-SUP-117", paymentType: "partial",
    lines: [
      { variantId: aSmall, unitId: carton, quantity: 5, rate: 10200, batchNo: "DEMO-A2", expiryDate: d(520) },
      { variantId: aLarge, unitId: bottle, quantity: 30, rate: 1500, batchNo: "DEMO-AL1", expiryDate: d(75) },
      { variantId: cBottle, unitId: bottle, quantity: 40, rate: 600, batchNo: "DEMO-C1", expiryDate: d(300) },
    ],
    freight: 2400, freightTreatment: "capitalize", freightOnSupplierBill: false, freightAccountId: cash.id,
    payment: { amount: 50000, moneyAccountId: bank.id, method: "bank_transfer", reference: "DEMO-TRX-1" },
  }, opt);
  const p3 = await postPurchase(ctx, {
    supplierId: supplier.id, date: d(-20), supplierInvoiceNo: "DEMO-SUP-130", paymentType: "cash",
    lines: [{ variantId: cBottle, unitId: bottle, quantity: 20, rate: 620, batchNo: "DEMO-C2", expiryDate: d(50) }],
    freight: 800, freightTreatment: "expense", freightAccountId: cash.id,
    payment: { amount: 12400, moneyAccountId: cash.id, method: "cash" },
  }, opt);

  const batch = async (no: string) => (await db.query.batches.findFirst({ where: and(eq(schema.batches.organizationId, orgId), eq(schema.batches.batchNo, no)) }))!;
  const A1 = await batch("DEMO-A1"), A2 = await batch("DEMO-A2"), B1 = await batch("DEMO-B1"), AL1 = await batch("DEMO-AL1"), C1 = await batch("DEMO-C1"), C2 = await batch("DEMO-C2");

  // Sales: credit (multi-batch split), partial, cash walk-in, with discounts.
  const s1 = await postSale(ctx, {
    customerId: farmA.id, date: d(-50), saleType: "credit", narration: "Demo credit sale",
    lines: [
      { variantId: aSmall, unitId: bottle, quantity: 30, rate: 1000, allocations: [{ batchId: A1.id, quantity: 30 }] },
      { variantId: bPack, unitId: packet, quantity: 40, rate: 450, discount: 500, allocations: [{ batchId: B1.id, quantity: 40 }] },
    ],
  }, opt);
  await postSale(ctx, {
    customerId: farmB.id, date: d(-30), saleType: "partial", receivedFrom: "Demo farm manager",
    lines: [
      { variantId: aSmall, unitId: bottle, quantity: 80, rate: 1000, allocations: [{ batchId: A1.id, quantity: 60 }, { batchId: A2.id, quantity: 20 }] },
      { variantId: cBottle, unitId: bottle, quantity: 10, rate: 780, allocations: [{ batchId: C1.id, quantity: 10 }] },
    ],
    invoiceDiscount: 1000, payment: { amount: 30000, moneyAccountId: cash.id, method: "cash" },
  }, opt);
  await postSale(ctx, {
    customerId: walkIn.id, date: d(-3), saleType: "cash", receivedFrom: "Walk-in customer",
    lines: [{ variantId: aLarge, unitId: bottle, quantity: 4, rate: 1850, allocations: [{ batchId: AL1.id, quantity: 4 }] }],
    payment: { amount: 7400, moneyAccountId: cash.id, method: "cash" },
  }, opt);
  const s4 = await postSale(ctx, {
    customerId: farmA.id, date: d(-1), saleType: "partial",
    lines: [
      { variantId: cBottle, unitId: bottle, quantity: 25, rate: 780, allocations: [{ batchId: C1.id, quantity: 15 }, { batchId: C2.id, quantity: 10 }] },
      { variantId: bPack, unitId: box, quantity: 5, rate: 4500, allocations: [{ batchId: B1.id, quantity: 5 }] },
    ],
    payment: { amount: 20000, moneyAccountId: wallet.id, method: "easypaisa", reference: "DEMO-EP-77" },
  }, opt);
  await postSale(ctx, {
    customerId: farmB.id, date: t, saleType: "credit",
    lines: [{ variantId: aLarge, unitId: bottle, quantity: 6, rate: 1850, allocations: [{ batchId: AL1.id, quantity: 6 }] }],
  }, opt);

  // Regular trade through the month — a typical small shop sells most days.
  await postSale(ctx, { customerId: farmA.id, date: d(-26), saleType: "credit", lines: [{ variantId: aSmall, unitId: bottle, quantity: 25, rate: 1000, allocations: [{ batchId: A2.id, quantity: 25 }] }] }, opt);
  await postSale(ctx, { customerId: walkIn.id, date: d(-22), saleType: "cash", receivedFrom: "Walk-in customer", lines: [{ variantId: bPack, unitId: packet, quantity: 30, rate: 450, allocations: [{ batchId: B1.id, quantity: 30 }] }], payment: { amount: 13500, moneyAccountId: cash.id, method: "cash" } }, opt);
  await postSale(ctx, { customerId: farmB.id, date: d(-18), saleType: "partial", lines: [
    { variantId: aLarge, unitId: bottle, quantity: 12, rate: 1850, allocations: [{ batchId: AL1.id, quantity: 12 }] },
    { variantId: bPack, unitId: packet, quantity: 40, rate: 450, allocations: [{ batchId: B1.id, quantity: 40 }] },
  ], payment: { amount: 25000, moneyAccountId: cash.id, method: "cash" } }, opt);
  await postSale(ctx, { customerId: walkIn.id, date: d(-14), saleType: "cash", receivedFrom: "Walk-in customer", lines: [{ variantId: aSmall, unitId: bottle, quantity: 10, rate: 1000, allocations: [{ batchId: A1.id, quantity: 10 }] }], payment: { amount: 10000, moneyAccountId: cash.id, method: "cash" } }, opt);
  await postSale(ctx, { customerId: farmA.id, date: d(-9), saleType: "credit", lines: [{ variantId: aSmall, unitId: bottle, quantity: 10, rate: 1000, allocations: [{ batchId: A2.id, quantity: 10 }] }, { variantId: cBottle, unitId: bottle, quantity: 10, rate: 780, allocations: [{ batchId: C1.id, quantity: 10 }] }] }, opt);
  await postSale(ctx, { customerId: walkIn.id, date: d(-6), saleType: "cash", receivedFrom: "Walk-in customer", lines: [{ variantId: bPack, unitId: packet, quantity: 25, rate: 450, allocations: [{ batchId: B1.id, quantity: 25 }] }], payment: { amount: 11250, moneyAccountId: wallet.id, method: "jazzcash", reference: "DEMO-JC-12" } }, opt);

  // Receipts & supplier payments
  await postPayment(ctx, { kind: "receipt", partyId: farmA.id, date: d(-25), amount: 25000, method: "cash", moneyAccountId: cash.id, narration: "Against opening balance" }, opt);
  await postPayment(ctx, { kind: "receipt", partyId: farmA.id, date: d(-10), amount: 30000, method: "bank_transfer", moneyAccountId: bank.id, reference: "DEMO-IBFT-9", allocations: [{ documentId: s1.id, amount: 30000 }] }, opt);
  await postPayment(ctx, { kind: "supplier_payment", partyId: supplier.id, date: d(-15), amount: 60000, method: "bank_transfer", moneyAccountId: bank.id, reference: "DEMO-PAY-3", allocations: [{ documentId: p1.id, amount: 60000 }] }, opt);

  await postPayment(ctx, { kind: "supplier_payment", partyId: supplier.id, date: d(-4), amount: 60000, method: "cash", moneyAccountId: cash.id, narration: "Part payment of balance" }, opt);
  await postPayment(ctx, { kind: "receipt", partyId: farmB.id, date: d(-2), amount: 40000, method: "bank_transfer", moneyAccountId: bank.id, reference: "DEMO-IBFT-14" }, opt);

  // Returns
  const s1Lines = await db.select().from(schema.saleAllocations).where(sql`${schema.saleAllocations.saleLineId} in (select id from sale_lines where sale_id = ${s1.id})`);
  await postSaleReturn(ctx, { saleId: s1.id, date: d(-45), reason: "Demo: 2 bottles returned unopened", settlement: "adjust_balance", lines: [{ allocationId: s1Lines[0].id, quantity: 2, disposition: "sellable" }] });
  const s4Allocs = await db.select().from(schema.saleAllocations).where(sql`${schema.saleAllocations.saleLineId} in (select id from sale_lines where sale_id = ${s4.id})`);
  await postSaleReturn(ctx, { saleId: s4.id, date: t, reason: "Demo: 1 bottle leaking on delivery", settlement: "adjust_balance", lines: [{ allocationId: s4Allocs[0].id, quantity: 1, disposition: "damaged" }] });
  const p3Line = await db.query.purchaseLines.findFirst({ where: eq(schema.purchaseLines.purchaseId, p3.id) });
  await postPurchaseReturn(ctx, { purchaseId: p3.id, date: d(-18), reason: "Demo: short-dated stock returned", settlement: "refund", refundAccountId: cash.id, lines: [{ purchaseLineId: p3Line!.id, quantity: 2 }] });

  // Expenses
  const cat = async (name: string) => (await db.query.expenseCategories.findFirst({ where: and(eq(schema.expenseCategories.organizationId, orgId), eq(schema.expenseCategories.name, name)) }))!.id;
  await createExpense(ctx, { date: d(-28), categoryId: await cat("Rent"), description: "Demo shop rent", amount: 12000, moneyAccountId: bank.id, method: "bank_transfer", payee: "Demo landlord" }, opt);
  await createExpense(ctx, { date: d(-12), categoryId: await cat("Software"), description: "Demo software subscription", amount: 3000, moneyAccountId: cash.id, method: "cash" }, opt);
  await createExpense(ctx, { date: d(-2), categoryId: await cat("Utilities"), description: "Demo electricity bill", amount: 4200, moneyAccountId: cash.id, method: "cash" }, opt);
  await createExpense(ctx, { date: t, categoryId: await cat("Transport"), description: "Demo delivery to Farm A", amount: 900, moneyAccountId: cash.id, method: "cash" }, opt);
  await postEquity(ctx, { type: "drawing", date: d(-5), moneyAccountId: cash.id, amount: 10000, reason: "Demo owner drawing" });

  // Inventory control: damage write-off and a quarantined batch.
  await postAdjustment(ctx, { date: d(-8), type: "damage", reason: "Demo: carton dropped", lines: [{ batchId: B1.id, quantity: 3 }] });
  await postAdjustment(ctx, { date: t, type: "quarantine", reason: "Demo: label check pending", lines: [{ batchId: C2.id, quantity: 1 }] });
}


/** Deletes every transaction of one organization (never TRUNCATE: other organizations must be untouched). */
async function wipeTransactions(tx: Tx, organizationId: string) {
    const org = organizationId;
    const steps = [
      sql`delete from sale_return_lines where return_id in (select id from sale_returns where organization_id=${org})`,
      sql`delete from sale_returns where organization_id=${org}`,
      sql`delete from purchase_return_lines where return_id in (select id from purchase_returns where organization_id=${org})`,
      sql`delete from purchase_returns where organization_id=${org}`,
      sql`delete from stock_exceptions where organization_id=${org}`,
      sql`delete from sale_allocations where sale_line_id in (select sl.id from sale_lines sl join sales s on s.id=sl.sale_id where s.organization_id=${org})`,
      sql`delete from sale_lines where sale_id in (select id from sales where organization_id=${org})`,
      sql`delete from payment_allocations where payment_id in (select id from payments where organization_id=${org})`,
      sql`delete from payments where organization_id=${org}`,
      sql`delete from sales where organization_id=${org}`,
      sql`delete from stock_adjustment_lines where adjustment_id in (select id from stock_adjustments where organization_id=${org})`,
      sql`delete from stock_adjustments where organization_id=${org}`,
      sql`delete from stock_movements where organization_id=${org}`,
      sql`delete from expenses where organization_id=${org}`,
      sql`delete from purchase_lines where purchase_id in (select id from purchases where organization_id=${org})`,
      sql`delete from batches where organization_id=${org}`,
      sql`delete from purchases where organization_id=${org}`,
      sql`delete from transfers where organization_id=${org}`,
      sql`delete from equity_transactions where organization_id=${org}`,
      sql`delete from journal_lines where organization_id=${org}`,
      sql`delete from journal_entries where organization_id=${org}`,
      sql`delete from opening_balances where organization_id=${org}`,
      sql`delete from customer_prices where organization_id=${org}`,
      sql`delete from document_revisions where organization_id=${org}`,
      sql`delete from import_errors where job_id in (select id from import_jobs where organization_id=${org})`,
      sql`delete from import_jobs where organization_id=${org}`,
      sql`delete from notifications where organization_id=${org}`,
    ];
    for (const st of steps) await tx.execute(st);
}

/**
 * Owner-only, one-way switch from demo to real use: removes all demo/test data (transactions, customers,
 * suppliers, extra cash/bank accounts, every medicine packing and rate, and medicines that are not on the
 * client's confirmed list), turns demo mode off and keeps users, roles, settings, the 39 confirmed names
 * and the audit log. Works in production on purpose.
 */
export async function startFresh(ctx: Ctx) {
  requirePerm(ctx, "demo.reset");
  await db.transaction(async (tx) => {
    const org = ctx.organizationId;
    await wipeTransactions(tx, org);
    await tx.execute(sql`delete from variant_units where variant_id in (select id from product_variants where organization_id=${org})`);
    await tx.execute(sql`delete from product_variants where organization_id=${org}`);
    const keep = CONFIRMED_MEDICINES.map((n) => n.toLowerCase());
    await tx.execute(sql`delete from products where organization_id=${org} and (is_demo or lower(name) not in ${keep})`);
    await tx.execute(sql`delete from customers where organization_id=${org} and not is_walk_in`);
    await tx.execute(sql`delete from suppliers where organization_id=${org}`);
    await tx.execute(sql`delete from money_accounts where organization_id=${org} and not is_default_cash`);
    await tx.execute(sql`delete from ledger_accounts la where la.organization_id=${org} and la.system_key is null and la.type='asset'
      and not exists (select 1 from money_accounts m where m.ledger_account_id = la.id)`);
    await tx.execute(sql`delete from number_sequences where organization_id=${org} and key <> 'product'`);
    await tx.execute(sql`insert into number_sequences (organization_id, key, next_value)
      select ${org}, 'customer', count(*) + 1 from customers where organization_id=${org}`);
    await tx.execute(sql`delete from categories c where c.organization_id=${org} and not exists (select 1 from products p where p.category_id=c.id)`);
    await tx.execute(sql`delete from manufacturers m where m.organization_id=${org} and not exists (select 1 from products p where p.manufacturer_id=m.id)`);
    await tx.execute(sql`update products set requires_configuration = true where organization_id=${org}`);
    await tx.execute(sql`insert into units (organization_id, code, name, allows_fraction) values (${org}, 'can', 'Can', false) on conflict do nothing`);
    await tx.execute(sql`update settings set data = jsonb_set(data, '{demo,enabled}', 'false'::jsonb) where organization_id=${org}`);
    await audit(tx, ctx, { action: "start_fresh", entity: "organization", entityId: org, reason: "Owner removed all demo data to start real use" });
  });
  clearAccountCache();
}

/** Admin-only demo reset. Preserves the 39-name catalogue (and any client-configured variants), users, roles, settings and audit history. */
export async function resetDemo(ctx: Ctx) {
  requirePerm(ctx, "demo.reset");
  if (process.env.APP_ENV === "production") throw new AppError("Demo reset is disabled in production.");
  const settings = await db.query.settings.findFirst({ where: eq(schema.settings.organizationId, ctx.organizationId) });
  if (!(settings?.data as { demo?: { enabled?: boolean } })?.demo?.enabled) throw new AppError("This organization is not a demo organization.");
  await db.transaction(async (tx) => {
    await wipeTransactions(tx, ctx.organizationId);
    await tx.execute(sql`delete from variant_units where variant_id in (select id from product_variants where is_demo and organization_id=${ctx.organizationId})`);
    await tx.execute(sql`delete from product_variants where is_demo and organization_id=${ctx.organizationId}`);
    await tx.execute(sql`delete from products where is_demo and organization_id=${ctx.organizationId}`);
    await tx.execute(sql`delete from customers where organization_id=${ctx.organizationId} and not is_walk_in`);
    await tx.execute(sql`delete from suppliers where organization_id=${ctx.organizationId}`);
    await tx.execute(sql`delete from money_accounts where organization_id=${ctx.organizationId} and not is_default_cash`);
    await tx.execute(sql`delete from ledger_accounts la where la.organization_id=${ctx.organizationId} and la.system_key is null and la.type='asset'
      and not exists (select 1 from money_accounts m where m.ledger_account_id = la.id)`);
    await tx.execute(sql`delete from number_sequences where organization_id=${ctx.organizationId} and key not in ('customer','supplier','product')`);
    await tx.execute(sql`delete from categories c where c.organization_id=${ctx.organizationId} and not exists (select 1 from products p where p.category_id=c.id)`);
    await tx.execute(sql`delete from manufacturers m where m.organization_id=${ctx.organizationId} and not exists (select 1 from products p where p.manufacturer_id=m.id)`);
    await audit(tx, ctx, { action: "demo_reset", entity: "organization", entityId: ctx.organizationId, reason: "Admin-confirmed demo reset" });
  });
  clearAccountCache();
  await seedDemoData(ctx);
}
