"use client";
import { ActionForm } from "@/components/client/forms";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

type Values = Partial<Record<string, string | number | null>>;
export function PartyForm({ kind, action, values = {}, isNew, today, redirectBase }: { kind: "customer" | "supplier"; action: (fd: FormData) => Promise<ActionResult<unknown>>; values?: Values; isNew: boolean; today: string; redirectBase: string }) {
  const v = (k: string) => (values[k] ?? "") as string;
  return (
    <ActionForm action={action} submitLabel={isNew ? `Create ${kind}` : "Save changes"} redirectTo={(d) => `${redirectBase}/${(d as { id: string }).id}`} className="card p-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={kind === "customer" ? "Customer name" : "Company name"} required htmlFor="name"><Input id="name" name="name" defaultValue={v("name")} required minLength={2} /></Field>
        {kind === "customer" ? <Field label="Farm / business name" htmlFor="farmName"><Input id="farmName" name="farmName" defaultValue={v("farmName")} /></Field> : <Field label="Contact person" htmlFor="contactPerson"><Input id="contactPerson" name="contactPerson" defaultValue={v("contactPerson")} /></Field>}
        {kind === "customer" && <Field label="Contact person" htmlFor="contactPerson"><Input id="contactPerson" name="contactPerson" defaultValue={v("contactPerson")} /></Field>}
        <Field label="Phone" htmlFor="phone"><Input id="phone" name="phone" inputMode="tel" defaultValue={v("phone")} placeholder="03xx-xxxxxxx" /></Field>
        <Field label="Second phone" htmlFor="phone2"><Input id="phone2" name="phone2" inputMode="tel" defaultValue={v("phone2")} /></Field>
        <Field label="WhatsApp" htmlFor="whatsapp" hint="Used to send bills on WhatsApp."><Input id="whatsapp" name="whatsapp" inputMode="tel" defaultValue={v("whatsapp")} /></Field>
        <Field label="Email" htmlFor="email"><Input id="email" name="email" type="email" defaultValue={v("email")} /></Field>
        <Field label="City" htmlFor="city"><Input id="city" name="city" defaultValue={v("city")} /></Field>
        <Field label="Address" htmlFor="address" className="md:col-span-2"><Input id="address" name="address" defaultValue={v("address")} /></Field>
        <Field label="Days to pay" htmlFor="paymentTermsDays" hint="How many days he gets to pay a bill."><Input id="paymentTermsDays" name="paymentTermsDays" type="number" min="0" max="365" defaultValue={v("paymentTermsDays")} /></Field>
        {kind === "customer" && <Field label="Maximum credit (Rs)" htmlFor="creditLimit" hint="The bill screen warns you if his balance goes above this. Leave empty for no limit."><Input id="creditLimit" name="creditLimit" type="number" min="0" step="0.01" defaultValue={v("creditLimit")} /></Field>}
        <Field label="Status" htmlFor="status"><Select id="status" name="status" defaultValue={v("status") || "active"}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
        {isNew && (
          <div className="grid gap-4 rounded-lg border border-dashed border-line p-3 md:col-span-2 md:grid-cols-2">
            <Field label="Old balance (Rs)" htmlFor="openingBalance" hint={kind === "customer" ? "Money this customer had to pay you before you started using this app. If he paid you extra in advance, put a minus (-) sign." : "Money you had to pay this supplier before you started using this app. If you paid him extra in advance, put a minus (-) sign."}>
              <Input id="openingBalance" name="openingBalance" type="number" step="0.01" defaultValue="" placeholder="0.00" />
            </Field>
            <Field label="Date" htmlFor="openingBalanceDate"><Input id="openingBalanceDate" name="openingBalanceDate" type="date" defaultValue={today} max={today} /></Field>
          </div>
        )}
        <Field label="Notes" htmlFor="notes" className="md:col-span-2"><Textarea id="notes" name="notes" defaultValue={v("notes")} /></Field>
      </div>
    </ActionForm>
  );
}
