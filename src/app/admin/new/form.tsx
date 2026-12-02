"use client";
import { useState, useTransition } from "react";
import { Copy, Loader2 } from "lucide-react";
import { Alert, Button, ButtonLink, Field, Input, Select } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import { createBusinessAction } from "../actions";

export function NewBusinessForm() {
  const [pending, start] = useTransition(); const toast = useToast();
  const [done, setDone] = useState<{ organizationId: string; ownerUsername: string; tempPassword: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (done) {
    const text = `Your shop account is ready.\nLogin: ${typeof window !== "undefined" ? window.location.origin : ""}/login\nUsername: ${done.ownerUsername}\nTemporary password: ${done.tempPassword}\nYou will be asked to choose your own password when you first sign in.`;
    return (
      <div className="space-y-3">
        <Alert tone="success" title="Business created">Send these details to the owner privately (WhatsApp). The password is shown only once.</Alert>
        <pre className="whitespace-pre-wrap rounded-lg bg-slate-100 p-3 font-mono text-sm">{text}</pre>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => { navigator.clipboard.writeText(text); toast("success", "Copied."); }}><Copy className="size-4" />Copy</Button>
          <ButtonLink href={`/admin/${done.organizationId}`}>Open business</ButtonLink>
        </div>
      </div>
    );
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => { const r = await createBusinessAction(fd); if (r.ok) setDone(r.data as never); else { setErr(r.error); toast("error", r.error); } }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Business name" required htmlFor="b-name"><Input id="b-name" name="businessName" required placeholder="e.g. Multan Poultry Medicines" /></Field>
        <Field label="Tagline on bills" htmlFor="b-tag"><Input id="b-tag" name="tagline" defaultValue="Poultry medicines" /></Field>
        <Field label="Owner's name" required htmlFor="b-owner"><Input id="b-owner" name="ownerName" required placeholder="e.g. Dr Aslam" /></Field>
        <Field label="Owner's username" required htmlFor="b-user" hint="Used to sign in. Letters and numbers, no spaces."><Input id="b-user" name="ownerUsername" required pattern="[A-Za-z0-9._\-]+" /></Field>
        <Field label="Phone / WhatsApp" htmlFor="b-phone"><Input id="b-phone" name="phone" inputMode="tel" /></Field>
        <Field label="City / address" htmlFor="b-city"><Input id="b-city" name="city" /></Field>
        <Field label="Medicine list" htmlFor="b-cat"><Select id="b-cat" name="catalogue" defaultValue="starter"><option value="starter">Start with 39 common poultry medicine names (no rates)</option><option value="empty">Start empty</option></Select></Field>
      </div>
      <fieldset className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Subscription</legend>
        <Field label="Plan" htmlFor="b-plan"><Select id="b-plan" name="plan" defaultValue="trial"><option value="trial">Free trial (14 days)</option><option value="basic">Basic</option><option value="business">Business</option><option value="lifetime">One-time</option></Select></Field>
        <Field label="Billing" htmlFor="b-bill"><Select id="b-bill" name="billing" defaultValue="monthly"><option value="monthly">Monthly</option><option value="yearly">Yearly</option><option value="one_time">One-time + yearly hosting</option><option value="free">Free</option></Select></Field>
        <Field label="Price (Rs)" htmlFor="b-price"><Input id="b-price" name="price" type="number" min="0" step="1" defaultValue="2500" /></Field>
        <Field label="Paid until" htmlFor="b-until" hint="Empty = 14 days for a trial, no end otherwise"><Input id="b-until" name="paidUntil" type="date" /></Field>
      </fieldset>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex justify-end"><Button disabled={pending}>{pending && <Loader2 className="size-4 animate-spin" />}Create business</Button></div>
    </form>
  );
}
