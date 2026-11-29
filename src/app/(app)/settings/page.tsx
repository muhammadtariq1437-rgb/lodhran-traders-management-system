import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { Alert, Badge, Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/client/forms";
import { addLookupAction, saveSettingsAction } from "./actions";

export const metadata = { title: "Business settings" };

export default async function Page() {
  const s = await requireUser("settings.manage");
  const st = await getSettings(db, s.organizationId);
  const [units, cats, methods] = await Promise.all([
    db.select().from(schema.units).where(eq(schema.units.organizationId, s.organizationId)),
    db.select().from(schema.expenseCategories).where(eq(schema.expenseCategories.organizationId, s.organizationId)),
    db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.organizationId, s.organizationId)),
  ]);
  const P = st.documents.prefixes;
  return (
    <div className="space-y-4">
      <PageHeader title="Business settings" crumbs={[{ label: "Administration" }, { label: "Settings" }]} description="Changes apply to new documents. Posted documents keep the snapshot taken when they were posted." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Business profile">
          <ActionForm action={saveSettingsAction.bind(null, "business")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Business name" required><Input name="name" defaultValue={st.business.name} required /></Field>
              <Field label="Representative"><Input name="representative" defaultValue={st.business.representative} /></Field>
              <Field label="Phones (comma separated)" className="sm:col-span-2"><Input name="phones" defaultValue={st.business.phones.join(", ")} /></Field>
              <Field label="Email"><Input name="email" type="email" defaultValue={st.business.email} /></Field>
              <Field label="Date format"><Select name="dateFormat" defaultValue={st.business.dateFormat}><option value="dd-MM-yyyy">dd-MM-yyyy</option><option value="dd/MM/yyyy">dd/MM/yyyy</option><option value="yyyy-MM-dd">yyyy-MM-dd</option></Select></Field>
              <Field label="Address" className="sm:col-span-2" hint={st.business.address ? undefined : "Not supplied yet — omitted from documents until entered."}><Input name="address" defaultValue={st.business.address} /></Field>
              <Field label="Tagline" className="sm:col-span-2"><Input name="tagline" defaultValue={st.business.tagline} /></Field>
              <Field label="Document footer" className="sm:col-span-2"><Input name="footer" defaultValue={st.business.footer} /></Field>
            </div>
            <p className="mt-2 text-xs text-muted">Currency PKR · time zone Asia/Karachi (fixed for this shop).</p>
          </ActionForm>
        </Card>
        <Card title="Documents & numbering">
          <ActionForm action={saveSettingsAction.bind(null, "documents")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Default paper size"><Select name="paperSize" defaultValue={st.documents.paperSize}><option>A4</option><option>A5</option></Select></Field>
              <Field label="Number padding (digits)"><Input name="numberPadding" type="number" min="3" max="8" defaultValue={st.documents.numberPadding} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="showStamp" defaultChecked={st.documents.showStamp} />Print the shop stamp on invoices & receipts</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="showBatchOnInvoice" defaultChecked={st.documents.showBatchOnInvoice} />Show batch numbers on invoices</label>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                {(["sale", "saleReturn", "purchase", "purchaseReturn", "receipt", "payment", "refund", "expense", "transfer", "adjustment"] as const).map((k) => (
                  <Field key={k} label={`${k.replace(/([A-Z])/g, " $1")} prefix`}><Input name={`prefix_${k}`} defaultValue={P[k]} maxLength={8} /></Field>
                ))}
              </div>
              <Field label="Invoice notes" className="sm:col-span-2"><Textarea name="invoiceNotes" defaultValue={st.documents.invoiceNotes} /></Field>
              <Field label="Terms" className="sm:col-span-2"><Textarea name="terms" defaultValue={st.documents.terms} /></Field>
            </div>
            <p className="mt-2 text-xs text-muted">Numbers are allocated by a locked database sequence, so concurrent users never receive the same number. The stamp is a visual mark only — not a certification or digital signature.</p>
          </ActionForm>
        </Card>
        <Card title="Tax (optional)">
          <Alert tone="info">Tax is disabled by default. No Pakistani tax rate is assumed and the system makes no compliance claims — configure only what your accountant confirms.</Alert>
          <ActionForm action={saveSettingsAction.bind(null, "tax")} className="mt-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={st.tax.enabled} />Enable tax</label>
              <Field label="Label"><Input name="label" defaultValue={st.tax.label} /></Field>
              <Field label="Default rate %"><Input name="defaultRatePercent" type="number" min="0" max="100" step="0.01" defaultValue={st.tax.defaultRatePercent} /></Field>
            </div>
          </ActionForm>
        </Card>
        <Card title="Inventory, cash & aging">
          <ActionForm action={saveSettingsAction.bind(null, "inventory")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Expiry warnings (days)" hint="e.g. 30, 60, 90"><Input name="expiryWarningDays" defaultValue={st.inventory.expiryWarningDays.join(", ")} /></Field>
              <Field label="Aging buckets (days)" hint="e.g. 30, 60, 90 → current, 1–30, 31–60, 61–90, >90"><Input name="agingBuckets" defaultValue={st.aging.buckets.join(", ")} /></Field>
              <Field label="Adjustment reasons (one per line)" className="sm:col-span-2"><Textarea name="adjustmentReasons" rows={5} defaultValue={st.inventory.adjustmentReasons.join("\n")} /></Field>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allowNegativeCash" defaultChecked={st.inventory.allowNegativeCash} />Allow any cash/bank account to go negative (overdraft). Leave off to block overspending.</label>
            </div>
          </ActionForm>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Units">
          <div className="mb-3 flex flex-wrap gap-1.5">{units.map((u) => <Badge key={u.id}>{u.name}{u.allowsFraction ? " · fractional" : ""}</Badge>)}</div>
          <ActionForm action={addLookupAction.bind(null, "unit")} submitLabel="Add unit" resetOnSuccess>
            <div className="grid grid-cols-2 gap-2"><Field label="Name"><Input name="name" required /></Field><Field label="Code"><Input name="code" required maxLength={20} /></Field>
              <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" name="allowsFraction" />Allow fractional quantities</label></div>
          </ActionForm>
        </Card>
        <Card title="Expense categories">
          <div className="mb-3 flex flex-wrap gap-1.5">{cats.map((c) => <Badge key={c.id} tone={c.isFreight ? "info" : "neutral"}>{c.name}</Badge>)}</div>
          <ActionForm action={addLookupAction.bind(null, "expense_category")} submitLabel="Add category" resetOnSuccess><Field label="Name"><Input name="name" required /></Field></ActionForm>
        </Card>
        <Card title="Payment methods">
          <div className="mb-3 flex flex-wrap gap-1.5">{methods.map((m) => <Badge key={m.id}>{m.name}</Badge>)}</div>
          <p className="mb-2 text-xs text-muted">Recording only — no external payment integration.</p>
          <ActionForm action={addLookupAction.bind(null, "payment_method")} submitLabel="Add method" resetOnSuccess><Field label="Name"><Input name="name" required /></Field></ActionForm>
        </Card>
      </div>
    </div>
  );
}
