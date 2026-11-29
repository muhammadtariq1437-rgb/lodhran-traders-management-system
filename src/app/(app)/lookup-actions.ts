"use server";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertUser } from "@/server/auth";
import { customerBalance, supplierBalance } from "@/server/accounting/ledger";
import { openDocuments } from "@/server/finance/payments";
import { resolvePrice } from "@/server/sales/sales";
import { formatMoney, m } from "@/lib/money";
import { todayPK } from "@/lib/dates";

const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => "\\" + c).trim()}%`;

export async function searchCustomers(q: string) {
  const s = await assertUser("customers.view");
  const rows = await db.execute<{ id: string; code: string; name: string; farm_name: string | null; phone: string | null; city: string | null; is_walk_in: boolean }>(sql`
    select id, code, name, farm_name, phone, city, is_walk_in from customers
    where organization_id=${s.organizationId} and status='active'
      and (${q.trim()} = '' or name ilike ${like(q)} or code ilike ${like(q)} or coalesce(phone,'') ilike ${like(q)} or coalesce(farm_name,'') ilike ${like(q)})
    order by is_walk_in desc, name limit 20`);
  return rows.map((r) => ({ value: r.id, label: r.name, hint: [r.code, r.farm_name, r.phone, r.city].filter(Boolean).join(" · "), meta: { walkIn: r.is_walk_in } }));
}

export async function searchSuppliers(q: string) {
  const s = await assertUser("suppliers.view");
  const rows = await db.execute<{ id: string; code: string; name: string; phone: string | null; city: string | null }>(sql`
    select id, code, name, phone, city from suppliers where organization_id=${s.organizationId} and status='active'
      and (${q.trim()} = '' or name ilike ${like(q)} or code ilike ${like(q)} or coalesce(phone,'') ilike ${like(q)})
    order by name limit 20`);
  return rows.map((r) => ({ value: r.id, label: r.name, hint: [r.code, r.phone, r.city].filter(Boolean).join(" · ") }));
}

/** Searches sellable/purchasable variants. Products still "requiring configuration" (no variant) are shown disabled. */
export async function searchVariants(q: string, purpose: "sale" | "purchase" = "sale") {
  const s = await assertUser("products.view");
  const today = todayPK();
  const rows = await db.execute<{ id: string | null; product_id: string; product: string; variant: string | null; sku: string | null; sellable: string; unit: string | null }>(sql`
    select v.id, p.id product_id, p.name product, v.name variant, v.sku, u.name unit,
      coalesce((select sum(b.available_qty) from batches b where b.variant_id=v.id and b.status='active' and (b.expiry_date is null or b.expiry_date >= ${today})),0) sellable
    from products p left join product_variants v on v.product_id=p.id and v.status='active' left join units u on u.id=v.base_unit_id
    where p.organization_id=${s.organizationId} and p.status='active'
      and (${q.trim()} = '' or p.name ilike ${like(q)} or coalesce(v.sku,'') ilike ${like(q)} or coalesce(v.barcode,'') = ${q.trim()} or coalesce(v.name,'') ilike ${like(q)})
    order by (v.id is null), p.name, v.name limit 30`);
  return rows.map((r) => r.id
    ? { value: r.id, label: `${r.product} — ${r.variant}`, hint: `${r.sku} · ${purpose === "sale" ? `in stock ${Number(r.sellable)} ${r.unit ?? ""}` : r.unit ?? ""}`, disabled: false }
    : { value: `cfg-${r.product_id}`, label: r.product, hint: "Requires configuration (add a variant with units and prices)", disabled: true });
}

export async function variantDetail(variantId: string, customerId: string | null, onDate?: string) {
  const s = await assertUser("products.view");
  const canCost = s.permissions.has("costs.view");
  const v = await db.query.productVariants.findFirst({ where: and(eq(schema.productVariants.id, variantId), eq(schema.productVariants.organizationId, s.organizationId)) });
  if (!v) return null;
  const product = await db.query.products.findFirst({ where: eq(schema.products.id, v.productId) });
  const baseUnit = await db.query.units.findFirst({ where: eq(schema.units.id, v.baseUnitId) });
  const conv = await db.execute<{ unit_id: string; name: string; factor: string; for_sale: boolean; for_purchase: boolean; allows_fraction: boolean }>(sql`
    select vu.unit_id, u.name, vu.factor, vu.for_sale, vu.for_purchase, u.allows_fraction from variant_units vu join units u on u.id=vu.unit_id where vu.variant_id=${variantId} order by vu.factor`);
  const units = [{ unitId: v.baseUnitId, name: baseUnit!.name, factor: "1", forSale: true, forPurchase: true, allowsFraction: baseUnit!.allowsFraction }, ...conv.map((c) => ({ unitId: c.unit_id, name: c.name, factor: c.factor, forSale: c.for_sale, forPurchase: c.for_purchase, allowsFraction: c.allows_fraction }))];
  const date = onDate ?? todayPK();
  const batches = await db.execute<{ id: string; batch_no: string; expiry_date: string | null; available_qty: string; status: string; unit_cost: string | null; sale_rate: string | null; location: string | null }>(sql`
    select id, batch_no, expiry_date, available_qty, status, unit_cost, sale_rate, location from batches
    where variant_id=${variantId} and organization_id=${s.organizationId} and branch_id=${s.branchId} and status in ('active','quarantined') and (available_qty <> 0 or status='active')
    order by expiry_date nulls last, received_date`);
  const prices: Record<string, { rate: string | null; source: string }> = {};
  for (const u of units) {
    if (customerId) {
      const p = await resolvePrice(db, s.organizationId, customerId, variantId, u.unitId, u.factor);
      prices[u.unitId] = { rate: p.rate ? m(p.rate) : null, source: p.source };
    } else prices[u.unitId] = { rate: v.defaultSaleRate ? m(Number(v.defaultSaleRate) * Number(u.factor)) : null, source: "default" };
  }
  return {
    id: v.id, name: `${product!.name} — ${v.name}`, sku: v.sku, baseUnitId: v.baseUnitId, units, prices,
    defaultPurchaseRate: v.defaultPurchaseRate, minimumSaleRate: v.minimumSaleRate,
    batches: batches.filter((b) => Number(b.available_qty) > 0 || b.status === "active").map((b) => ({
      id: b.id, batchNo: b.batch_no, expiryDate: b.expiry_date, available: b.available_qty, status: b.status,
      expired: !!b.expiry_date && b.expiry_date < date, saleRate: b.sale_rate, location: b.location, ...(canCost ? { unitCost: b.unit_cost } : {}),
    })),
  };
}

export async function partySummary(kind: "customer" | "supplier", id: string) {
  const s = await assertUser(kind === "customer" ? "customers.view" : "suppliers.view");
  if (kind === "customer") {
    const c = await db.query.customers.findFirst({ where: and(eq(schema.customers.id, id), eq(schema.customers.organizationId, s.organizationId)) });
    if (!c) return null;
    const bal = await customerBalance(db, s.organizationId, id);
    const open = await openDocuments(db, s.organizationId, "sale", id);
    return { name: c.name, balance: m(bal), balanceText: formatMoney(bal), creditLimit: c.creditLimit, walkIn: c.isWalkIn, phone: c.phone, open };
  }
  const sp = await db.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, id), eq(schema.suppliers.organizationId, s.organizationId)) });
  if (!sp) return null;
  const bal = await supplierBalance(db, s.organizationId, id);
  const open = await openDocuments(db, s.organizationId, "purchase", id);
  return { name: sp.name, balance: m(bal), balanceText: formatMoney(bal), creditLimit: null, walkIn: false, phone: sp.phone, open };
}

export async function moneyAccountOptions() {
  const s = await assertUser();
  const rows = await db.select().from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, s.organizationId), eq(schema.moneyAccounts.status, "active")));
  return rows.map((r) => ({ value: r.id, label: r.name, type: r.type, isDefault: r.isDefaultCash }));
}
