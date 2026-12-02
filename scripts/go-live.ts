/**
 * One-time switch of the live system from demo to real data (requested by the owner on 2 Dec 2026).
 * Runs during deploy. It does nothing unless the organization is still in demo mode AND has never gone live,
 * so it can never wipe real data: once it has run (or the owner pressed "Start fresh" himself) it is a no-op.
 *
 * Real data entered (from the owner's supplier bill and sale bill):
 *  - IMMUNO SHIELD, Can 5 Ltr: sale 21,500 · purchase 18,773 · 8 cans · batch 9403261102 (stock date 26-11-2026)
 *  - BONIVIN, Can 5 Ltr:       sale 15,000 · purchase 11,798 · 8 cans · batch 9405261105 (stock date 26-11-2026)
 *  - Customer Ch. Tahir sb; credit bill dated 26-11-2026, note "Rent Paid", 8 + 8 cans = Rs 292,000
 */
import "dotenv/config";
import { and, eq, sql } from "drizzle-orm";
import { db, schema, sqlClient } from "../src/db";
import { startFresh } from "../src/server/demo/demo";
import { quickSetupMedicine } from "../src/server/master/products";
import { createCustomer } from "../src/server/master/parties";
import { postSale } from "../src/server/sales/sales";
import { ALL_PERMISSIONS } from "../src/lib/permissions";

async function main() {
  const org = await db.query.organizations.findFirst();
  if (!org) return console.log("go-live: no organization — skipped.");
  const st = await db.query.settings.findFirst({ where: eq(schema.settings.organizationId, org.id) });
  const data = (st?.data ?? {}) as { demo?: { enabled?: boolean }; goLive?: { done?: boolean } };
  if (data.goLive?.done || !data.demo?.enabled) return console.log("go-live: already live — skipped.");

  const owner = await db.query.users.findFirst({ where: and(eq(schema.users.organizationId, org.id), eq(schema.users.username, process.env.SEED_OWNER_USERNAME || "owner")) });
  const branch = await db.query.branches.findFirst({ where: eq(schema.branches.organizationId, org.id) });
  if (!owner || !branch) throw new Error("go-live: owner user or branch not found.");
  const ctx = { organizationId: org.id, branchId: branch.id, userId: owner.id, permissions: new Set(ALL_PERMISSIONS) };

  await startFresh(ctx as never);

  const can = await db.query.units.findFirst({ where: and(eq(schema.units.organizationId, org.id), eq(schema.units.code, "can")) });
  const product = (name: string) => db.query.products.findFirst({ where: and(eq(schema.products.organizationId, org.id), sql`lower(${schema.products.name}) = lower(${name})`) });
  const imm = await product("IMMUNO SHIELD");
  const bon = await product("BONIVIN");
  if (!can || !imm || !bon) throw new Error("go-live: Can unit or medicine names missing.");

  const a = await quickSetupMedicine(ctx as never, { productId: imm.id, unitId: can.id, packing: "5 Ltr", saleRate: 21500, purchaseRate: 18773, stockQty: 8, batchNo: "9403261102", stockDate: "2026-11-26" });
  const b = await quickSetupMedicine(ctx as never, { productId: bon.id, unitId: can.id, packing: "5 Ltr", saleRate: 15000, purchaseRate: 11798, stockQty: 8, batchNo: "9405261105", stockDate: "2026-11-26" });
  const batch = async (variantId: string) => (await db.query.batches.findFirst({ where: eq(schema.batches.variantId, variantId) }))!.id;

  const tahir = await createCustomer(ctx as never, { name: "Ch. Tahir sb" } as never);
  await postSale(ctx as never, {
    customerId: tahir.id, date: "2026-11-26", saleType: "credit", narration: "Rent Paid",
    lines: [
      { variantId: a.variantId, unitId: can.id, quantity: 8, rate: 21500, allocations: [{ batchId: await batch(a.variantId), quantity: 8 }] },
      { variantId: b.variantId, unitId: can.id, quantity: 8, rate: 15000, allocations: [{ batchId: await batch(b.variantId), quantity: 8 }] },
    ],
  } as never);

  await db.execute(sql`update settings set data = jsonb_set(data, '{goLive}', '{"done": true, "on": "2026-12-02"}'::jsonb) where organization_id=${org.id}`);
  console.log("go-live: demo data removed and the first real bill (Ch. Tahir sb, Rs 292,000) entered.");
}
main().then(() => sqlClient.end()).catch(async (e) => { console.error(e); await sqlClient.end(); process.exit(1); });
