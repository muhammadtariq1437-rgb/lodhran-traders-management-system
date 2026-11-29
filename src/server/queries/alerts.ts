import { sql } from "drizzle-orm";
import { db } from "@/db";
import { todayPK, addDays } from "@/lib/dates";
import { getSettings } from "../core/settings";

export type AlertRow = { kind: "expired" | "expiring" | "quarantined" | "out_of_stock" | "low_stock" | "negative" | "exception"; title: string; detail: string; href: string; days?: number; severity: "critical" | "warning" | "info" };

/** All operational alerts, computed from live data (no stored flags). */
export async function stockAlerts(organizationId: string) {
  const settings = await getSettings(db, organizationId);
  const today = todayPK();
  const maxDays = Math.max(...settings.inventory.expiryWarningDays, 30);
  const horizon = addDays(today, maxDays);
  const batches = await db.execute<{ id: string; batch_no: string; expiry_date: string | null; available_qty: string; status: string; product: string; variant: string; variant_id: string }>(sql`
    select b.id, b.batch_no, b.expiry_date, b.available_qty, b.status, p.name product, v.name variant, v.id variant_id
    from batches b join product_variants v on v.id=b.variant_id join products p on p.id=v.product_id
    where b.organization_id=${organizationId} and b.available_qty <> 0 and b.status in ('active','quarantined')
      and (b.status='quarantined' or b.available_qty < 0 or (b.expiry_date is not null and b.expiry_date <= ${horizon}))
    order by b.expiry_date nulls last`);
  const stock = await db.execute<{ variant_id: string; product: string; variant: string; sellable: string; reorder_level: string | null; total: string }>(sql`
    select v.id variant_id, p.name product, v.name variant, v.reorder_level,
      coalesce(sum(case when b.status='active' and (b.expiry_date is null or b.expiry_date >= ${today}) then b.available_qty end),0) sellable,
      coalesce(sum(b.available_qty),0) total
    from product_variants v join products p on p.id=v.product_id left join batches b on b.variant_id=v.id
    where v.organization_id=${organizationId} and v.status='active' and p.status='active'
    group by v.id, p.name, v.name`);
  const [ex] = await db.execute<{ n: number }>(sql`select count(*)::int n from stock_exceptions where organization_id=${organizationId} and status='open'`);

  const out: AlertRow[] = [];
  for (const b of batches) {
    const name = `${b.product} · ${b.variant} · batch ${b.batch_no}`;
    if (Number(b.available_qty) < 0) out.push({ kind: "negative", title: "Negative stock", detail: `${name}: ${b.available_qty}`, href: "/inventory/exceptions", severity: "critical" });
    else if (b.status === "quarantined") out.push({ kind: "quarantined", title: "Quarantined", detail: `${name}: ${b.available_qty} held`, href: `/inventory/batches/${b.id}`, severity: "warning" });
    else if (b.expiry_date && b.expiry_date < today) out.push({ kind: "expired", title: "Expired — blocked from sale", detail: `${name}: ${b.available_qty} expired ${b.expiry_date}`, href: `/inventory/batches/${b.id}`, severity: "critical" });
    else if (b.expiry_date) {
      const days = Math.round((Date.parse(b.expiry_date) - Date.parse(today)) / 864e5);
      out.push({ kind: "expiring", title: `Expiring in ${days} day${days === 1 ? "" : "s"}`, detail: `${name}: ${b.available_qty} left`, href: `/inventory/batches/${b.id}`, days, severity: days <= Math.min(...settings.inventory.expiryWarningDays) ? "warning" : "info" });
    }
  }
  for (const v of stock) {
    if (Number(v.sellable) <= 0 && Number(v.total) >= 0) out.push({ kind: "out_of_stock", title: "Out of stock", detail: `${v.product} · ${v.variant}`, href: `/inventory?variant=${v.variant_id}`, severity: "warning" });
    else if (v.reorder_level !== null && Number(v.sellable) <= Number(v.reorder_level)) out.push({ kind: "low_stock", title: "Reorder", detail: `${v.product} · ${v.variant}: ${v.sellable} left (reorder at ${Number(v.reorder_level)})`, href: `/inventory?variant=${v.variant_id}`, severity: "warning" });
  }
  if (ex.n > 0) out.push({ kind: "exception", title: "Open stock exceptions", detail: `${ex.n} oversale override(s) awaiting reconciliation`, href: "/inventory/exceptions", severity: "critical" });
  return out;
}

export async function alertCount(organizationId: string) {
  const a = await stockAlerts(organizationId);
  return a.filter((x) => x.severity !== "info").length;
}
