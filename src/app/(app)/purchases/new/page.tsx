import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import { Alert, PageHeader } from "@/components/ui";
import { PurchaseForm, type PurchaseInitial } from "./purchase-form";

export const metadata = { title: "New purchase" };

export default async function Page({ searchParams }: { searchParams: Promise<{ correct?: string; supplier?: string }> }) {
  const s = await requireUser("purchases.create");
  const sp = await searchParams;
  const settings = await getSettings(db, s.organizationId);
  const accounts = (await db.select().from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, s.organizationId), eq(schema.moneyAccounts.status, "active")))).map((a) => ({ value: a.id, label: a.name, isDefault: a.isDefaultCash }));
  const methods = await db.select({ code: schema.paymentMethods.code, name: schema.paymentMethods.name }).from(schema.paymentMethods).where(and(eq(schema.paymentMethods.organizationId, s.organizationId), eq(schema.paymentMethods.active, true)));
  let initial: PurchaseInitial | undefined, correction: { id: string; number: string } | undefined, blocked: string | null = null, preset: { id: string; name: string } | undefined;
  if (isUuid(sp.supplier)) {
    const sup = await db.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, sp.supplier), eq(schema.suppliers.organizationId, s.organizationId)) });
    if (sup) preset = { id: sup.id, name: sup.name };
  }
  if (isUuid(sp.correct)) {
    if (!s.permissions.has("purchases.correct")) blocked = "You do not have permission to correct purchases.";
    const p = await db.query.purchases.findFirst({ where: and(eq(schema.purchases.id, sp.correct), eq(schema.purchases.organizationId, s.organizationId)) });
    if (!p || p.status !== "posted") blocked = "Only posted purchases can be corrected.";
    else if (!blocked) {
      const sup = await db.query.suppliers.findFirst({ where: eq(schema.suppliers.id, p.supplierId) });
      const lines = (await db.select().from(schema.purchaseLines).where(eq(schema.purchaseLines.purchaseId, p.id))).sort((a, b) => a.lineNo - b.lineNo);
      correction = { id: p.id, number: p.number };
      initial = {
        supplierId: p.supplierId, supplierLabel: sup?.name ?? "", date: p.date, supplierInvoiceNo: p.supplierInvoiceNo ?? "", paymentType: p.paymentType as PurchaseInitial["paymentType"],
        invoiceDiscount: String(Number(p.invoiceDiscount)), tax: String(Number(p.tax)), freight: String(Number(p.freight)), freightTreatment: p.freightTreatment as "capitalize" | "expense",
        freightOnSupplierBill: p.freightOnSupplierBill, freightAccountId: p.freightAccountId ?? "", paid: String(Number(p.paid)), accountId: p.moneyAccountId ?? "", method: "cash", notes: p.notes ?? "",
        lines: lines.map((l) => { const sn = l.snapshot as { product: string; variant: string }; return { variantId: l.variantId, label: `${sn.product} — ${sn.variant}`, unitId: l.unitId, quantity: String(Number(l.quantity)), rate: String(Number(l.rate)), discount: String(Number(l.discount)), batchNo: l.batchNo.replace(/#\d+$/, ""), expiryDate: l.expiryDate ?? "", mfgDate: l.mfgDate ?? "", saleRate: l.saleRate ? String(Number(l.saleRate) * Number(l.factor)) : "" }; }),
      };
    }
  }
  return (
    <div>
      <PageHeader title={correction ? `Correct purchase ${correction.number}` : "Add stock (purchase)"} crumbs={[{ href: "/purchases", label: "Purchase bills" }, { label: correction ? "Correct" : "New" }]} description="Enter the supplier bill: medicine, batch number, expiry, quantity and rate. The stock goes up when you save." />
      {blocked ? <Alert tone="danger">{blocked}</Alert> : <PurchaseForm accounts={accounts} methods={methods} today={todayPK()} taxEnabled={settings.tax.enabled} initial={initial} correction={correction} presetSupplier={preset} />}
    </div>
  );
}
