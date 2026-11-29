import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import { PageHeader } from "@/components/ui";
import { AdjustForm } from "./adjust-form";

export const metadata = { title: "Stock adjustment" };
export default async function Page({ searchParams }: { searchParams: Promise<{ batch?: string; type?: string }> }) {
  const s = await requireUser("inventory.adjust");
  const sp = await searchParams;
  const settings = await getSettings(db, s.organizationId);
  let preset;
  if (isUuid(sp.batch)) {
    const [b] = await db.execute<{ id: string; variant_id: string; label: string }>(sql`select b.id, b.variant_id, p.name || ' — ' || v.name label from batches b join product_variants v on v.id=b.variant_id join products p on p.id=v.product_id where b.id=${sp.batch} and b.organization_id=${s.organizationId}`);
    if (b) preset = { variantId: b.variant_id, label: b.label, batchId: b.id, type: sp.type };
  }
  return <div className="max-w-3xl"><PageHeader title="Stock adjustment" crumbs={[{ href: "/inventory/adjustments", label: "Adjustments" }, { label: "New" }]} description="Every adjustment needs a reason, is valued at the batch's actual cost and is audited. Expired stock can only be quarantined, written off, disposed or returned to the supplier." />
    <AdjustForm today={todayPK()} reasons={settings.inventory.adjustmentReasons} preset={preset} seeCost={s.permissions.has("costs.view")} /></div>;
}
