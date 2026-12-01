import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import { PageHeader } from "@/components/ui";
import { PaymentForm } from "./payment-form";

export const metadata = { title: "Record payment" };
export default async function Page({ searchParams }: { searchParams: Promise<{ kind?: string; party?: string }> }) {
  const sp = await searchParams;
  const kind = sp.kind === "supplier_payment" ? "supplier_payment" : "receipt";
  const s = await requireUser(kind === "receipt" ? "payments.receive" : "payments.pay");
  const accounts = (await db.select().from(schema.moneyAccounts).where(and(eq(schema.moneyAccounts.organizationId, s.organizationId), eq(schema.moneyAccounts.status, "active")))).map((a) => ({ value: a.id, label: a.name, isDefault: a.isDefaultCash }));
  const methods = await db.select({ code: schema.paymentMethods.code, name: schema.paymentMethods.name }).from(schema.paymentMethods).where(and(eq(schema.paymentMethods.organizationId, s.organizationId), eq(schema.paymentMethods.active, true)));
  let preset: { id: string; name: string } | undefined;
  if (isUuid(sp.party)) {
    const t = kind === "receipt" ? schema.customers : schema.suppliers;
    const [p] = await db.select({ id: t.id, name: t.name }).from(t).where(and(eq(t.id, sp.party), eq(t.organizationId, s.organizationId)));
    preset = p;
  }
  return (
    <div className="max-w-6xl">
      <PageHeader title={kind === "receipt" ? "Receive money from customer" : "Pay supplier"} crumbs={[{ href: "/payments", label: "Money received & paid" }, { label: "New" }]} />
      <PaymentForm kind={kind} accounts={accounts} methods={methods} today={todayPK()} preset={preset} />
    </div>
  );
}
