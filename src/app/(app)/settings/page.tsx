import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { Alert, Badge, Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/client/forms";
import { addLookupAction, saveSettingsAction } from "./actions";
import { BrandUpload } from "./brand-upload";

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
  const assets = await db.select({ kind: schema.orgAssets.kind, updatedAt: schema.orgAssets.updatedAt }).from(schema.orgAssets).where(eq(schema.orgAssets.organizationId, s.organizationId));
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, s.organizationId) });
  const has = (k: string) => assets.some((a) => a.kind === k) || !!org?.legacyBrand;
  const ver = (k: string) => String(assets.find((a) => a.kind === k)?.updatedAt?.getTime() ?? 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Business settings" crumbs={[{ label: "Administration" }, { label: "Settings" }]} description="Changes apply to new bills only. Old bills stay as they were." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Logo & stamp (printed on bills)" className="xl:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <BrandUpload kind="logo" label="Shop logo" hint="PNG or JPG, under 500 KB. Shows in the menu and at the top of bills." has={has("logo")} version={ver("logo")} />
            <BrandUpload kind="stamp" label="Shop stamp" hint="PNG with a clear background works best. Prints at the bottom of bills." has={has("stamp")} version={ver("stamp")} />
          </div>
        </Card>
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
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="showStamp" defaultChecked={st.documents.showStamp} />Print the shop stamp on bills & receipts</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="showBatchOnInvoice" defaultChecked={st.documents.showBatchOnInvoice} />Show batch numbers on bills</label>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                {(["sale", "saleReturn", "purchase", "purchaseReturn", "receipt", "payment", "refund", "expense", "transfer", "adjustment"] as const).map((k) => (
                  <Field key={k} label={`${k.replace(/([A-Z])/g, " $1")} prefix`}><Input name={`prefix_${k}`} defaultValue={P[k]} maxLength={8} /></Field>
                ))}
              </div>
              <Field label="Note on bill" className="sm:col-span-2"><Textarea name="invoiceNotes" defaultValue={st.documents.invoiceNotes} /></Field>
              <Field label="Days to pay" className="sm:col-span-2"><Textarea name="terms" defaultValue={st.documents.terms} /></Field>
            </div>
            <p className="mt-2 text-xs text-muted">Bill numbers are never repeated. The stamp is only a picture, not a legal signature.</p>
          </ActionForm>
        </Card>
        <Card title="Tax (optional)">
          <Alert tone="info">Tax is off. Turn it on only if your accountant tells you to.</Alert>
          <ActionForm action={saveSettingsAction.bind(null, "tax")} className="mt-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={st.tax.enabled} />Enable tax</label>
              <Field label="Label"><Input name="label" defaultValue={st.tax.label} /></Field>
              <Field label="Default rate %"><Input name="defaultRatePercent" type="number" min="0" max="100" step="0.01" defaultValue={st.tax.defaultRatePercent} /></Field>
            </div>
          </ActionForm>
        </Card>
        <Card title="Stock, cash & dues">
          <ActionForm action={saveSettingsAction.bind(null, "inventory")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Expiry warnings (days)" hint="e.g. 30, 60, 90"><Input name="expiryWarningDays" defaultValue={st.inventory.expiryWarningDays.join(", ")} /></Field>
              <Field label="Late payment groups (days)" hint="e.g. 30, 60, 90 → current, 1–30, 31–60, 61–90, >90"><Input name="agingBuckets" defaultValue={st.aging.buckets.join(", ")} /></Field>
              <Field label="Stock correction reasons (one per line)" className="sm:col-span-2"><Textarea name="adjustmentReasons" rows={5} defaultValue={st.inventory.adjustmentReasons.join("\n")} /></Field>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allowNegativeCash" defaultChecked={st.inventory.allowNegativeCash} />Allow a cash/bank balance to go below zero. Leave off to stop spending more than you have.</label>
            </div>
          </ActionForm>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Units">
          <div className="mb-3 flex flex-wrap gap-1.5">{units.map((u) => <Badge key={u.id}>{u.name}{u.allowsFraction ? " · decimals allowed" : ""}</Badge>)}</div>
          <ActionForm action={addLookupAction.bind(null, "unit")} submitLabel="Add unit" resetOnSuccess>
            <div className="grid grid-cols-2 gap-2"><Field label="Name"><Input name="name" required /></Field><Field label="Code"><Input name="code" required maxLength={20} /></Field>
              <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" name="allowsFraction" />Allow decimal quantities (like 0.5)</label></div>
          </ActionForm>
        </Card>
        <Card title="Expense categories">
          <div className="mb-3 flex flex-wrap gap-1.5">{cats.map((c) => <Badge key={c.id} tone={c.isFreight ? "info" : "neutral"}>{c.name}</Badge>)}</div>
          <ActionForm action={addLookupAction.bind(null, "expense_category")} submitLabel="Add category" resetOnSuccess><Field label="Name"><Input name="name" required /></Field></ActionForm>
        </Card>
        <Card title="Payment methods">
          <div className="mb-3 flex flex-wrap gap-1.5">{methods.map((m) => <Badge key={m.id}>{m.name}</Badge>)}</div>
          <p className="mb-2 text-xs text-muted">For your record only.</p>
          <ActionForm action={addLookupAction.bind(null, "payment_method")} submitLabel="Add method" resetOnSuccess><Field label="Name"><Input name="name" required /></Field></ActionForm>
        </Card>
      </div>
    </div>
  );
}
