"use client";
import { ActionForm } from "@/components/client/forms";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

export function ExpenseForm({ action, categories, accounts, methods, today, values, correction }: {
  action: (fd: FormData) => Promise<ActionResult<unknown>>; categories: { id: string; name: string }[]; accounts: { id: string; name: string; isDefault: boolean }[]; methods: { code: string; name: string }[]; today: string;
  values?: { date: string; categoryId: string; description: string; amount: string; moneyAccountId: string; method: string; payee: string | null; narration: string | null; notes: string | null }; correction?: boolean;
}) {
  return (
    <ActionForm action={action} submitLabel={correction ? "Post correction" : "Record expense"} redirectTo={(d) => `/expenses/${(d as { id: string }).id}`} className="card p-5">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Category" required><Select name="categoryId" defaultValue={values?.categoryId} required>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Date" required><Input name="date" type="date" defaultValue={values?.date ?? today} max={today} required /></Field>
        <Field label="Description" required className="md:col-span-2"><Input name="description" defaultValue={values?.description} required /></Field>
        <Field label="Amount (Rs)" required><Input name="amount" type="number" min="0.01" step="0.01" defaultValue={values?.amount} required /></Field>
        <Field label="Payee"><Input name="payee" defaultValue={values?.payee ?? ""} /></Field>
        <Field label="Paid from" required><Select name="moneyAccountId" defaultValue={values?.moneyAccountId ?? accounts.find((a) => a.isDefault)?.id}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label="Method"><Select name="method" defaultValue={values?.method ?? "cash"}>{methods.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</Select></Field>
        <Field label="Narration" className="md:col-span-2"><Input name="narration" defaultValue={values?.narration ?? ""} /></Field>
        <Field label="Notes" className="md:col-span-2"><Textarea name="notes" defaultValue={values?.notes ?? ""} /></Field>
        {correction && <Field label="Reason for correction" required className="md:col-span-2"><Textarea name="reason" required minLength={3} /></Field>}
      </div>
      <p className="mt-3 text-xs text-muted">Freight on purchases should be entered on the purchase itself (capitalized or expensed there) to avoid counting it twice.</p>
    </ActionForm>
  );
}
