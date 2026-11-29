import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { todayPK } from "@/lib/dates";
import { PageHeader, Alert } from "@/components/ui";
import { PosForm, type PosInitial } from "./pos-form";

export const metadata = { title: "New sale" };

export default async function PosPage({ searchParams }: { searchParams: Promise<{ correct?: string }> }) {
  const s = await requireUser("sales.create");
  const { correct } = await searchParams;
  const settings = await getSettings(db, s.organizationId);
  const walkIn = (await db.query.customers.findFirst({ where: and(eq(schema.customers.organizationId, s.organizationId), eq(schema.customers.isWalkIn, true)) }))!;
  const accounts = (await db.select().from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, s.organizationId), eq(schema.moneyAccounts.status, "active"))))
    .map((a) => ({ value: a.id, label: a.name, type: a.type, isDefault: a.isDefaultCash }));
  const methods = await db.select({ code: schema.paymentMethods.code, name: schema.paymentMethods.name }).from(schema.paymentMethods).where(and(eq(schema.paymentMethods.organizationId, s.organizationId), eq(schema.paymentMethods.active, true)));

  let correction: { id: string; number: string } | undefined;
  let initial: PosInitial | undefined;
  let blocked: string | null = null;
  let released: Record<string, number> | undefined;
  if (correct) {
    if (!s.permissions.has("sales.correct")) blocked = "You do not have permission to correct invoices.";
    const sale = await db.query.sales.findFirst({ where: and(eq(schema.sales.id, correct), eq(schema.sales.organizationId, s.organizationId)) });
    if (!sale || sale.status !== "posted") blocked = "Only posted invoices can be corrected.";
    else if (!blocked) {
      const customer = await db.query.customers.findFirst({ where: eq(schema.customers.id, sale.customerId) });
      const lines = await db.select().from(schema.saleLines).where(eq(schema.saleLines.saleId, sale.id));
      const allocs = lines.length ? await db.select().from(schema.saleAllocations).where(inArray(schema.saleAllocations.saleLineId, lines.map((l) => l.id))) : [];
      released = {};
      for (const a of allocs) if (a.batchId) released[a.batchId] = (released[a.batchId] ?? 0) + Number(a.baseQuantity);
      correction = { id: sale.id, number: sale.number };
      initial = {
        customerId: sale.customerId, customerLabel: customer?.name ?? "", date: sale.date, saleType: sale.saleType as PosInitial["saleType"],
        invoiceDiscount: sale.invoiceDiscount, taxPercent: "0", paid: sale.paid, accountId: sale.moneyAccountId ?? "", method: sale.paymentMethod ?? "cash",
        reference: "", receivedFrom: sale.receivedFrom ?? "", narration: sale.narration ?? "", stockOverrideReason: "",
        lines: lines.sort((a, b) => a.lineNo - b.lineNo).map((l) => ({
          variantId: l.variantId, label: `${(l.snapshot as { product?: string })?.product ?? ""} — ${(l.snapshot as { variant?: string })?.variant ?? ""}`,
          unitId: l.unitId, quantity: String(Number(l.quantity)), rate: String(Number(l.rate)), discount: String(Number(l.discount)), priceReason: l.priceOverrideReason ?? "",
          allocations: allocs.filter((a) => a.saleLineId === l.id).map((a) => ({ batchId: a.batchId, quantity: String(Number(a.baseQuantity) / Number(l.factor)) })),
        })),
      };
      if (Number(sale.tax) > 0) {
        const taxable = Number(sale.subtotal) - Number(sale.invoiceDiscount);
        initial.taxPercent = taxable ? String(Math.round((Number(sale.tax) / taxable) * 10000) / 100) : "0";
      }
    }
  }

  return (
    <div>
      <PageHeader title={correction ? `Correct invoice ${correction.number}` : "New sale"} crumbs={[{ href: "/sales", label: "Sales" }, { label: correction ? "Correct" : "POS" }]}
        description={correction ? "The batches from the original invoice are released when the correction posts. Review every line before posting." : "Choose batches manually for every line. Expired stock is blocked."} />
      {blocked ? <Alert tone="danger">{blocked}</Alert> : (
        <PosForm walkIn={{ id: walkIn.id, name: walkIn.name }} accounts={accounts} methods={methods} today={todayPK()} userKey={s.userId}
          tax={{ enabled: settings.tax.enabled, label: settings.tax.label, rate: settings.tax.defaultRatePercent }}
          perms={{ priceOverride: s.permissions.has("sales.price_override"), stockOverride: s.permissions.has("sales.stock_override"), createCustomer: s.permissions.has("customers.manage"), seeCost: s.permissions.has("costs.view") }}
          correction={correction} initial={initial} released={released} />
      )}
    </div>
  );
}
