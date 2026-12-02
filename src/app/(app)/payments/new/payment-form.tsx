"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Combobox } from "@/components/client/combobox";
import { useToast } from "@/components/client/toast";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { D, formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { partySummary, searchCustomers, searchSuppliers } from "../../lookup-actions";
import { postPaymentAction } from "../actions";

type Summary = Awaited<ReturnType<typeof partySummary>>;
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()));

export function PaymentForm({ kind, accounts, methods, today, preset }: { kind: "receipt" | "supplier_payment"; accounts: { value: string; label: string; isDefault: boolean }[]; methods: { code: string; name: string }[]; today: string; preset?: { id: string; name: string } }) {
  const isReceipt = kind === "receipt";
  const [partyId, setPartyId] = useState<string | null>(preset?.id ?? null);
  const [summary, setSummary] = useState<Summary>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(accounts.find((a) => a.isDefault)?.value ?? accounts[0]?.value ?? "");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [narration, setNarration] = useState("");
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [idem] = useState(newKey);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  useEffect(() => { if (partyId) partySummary(isReceipt ? "customer" : "supplier", partyId).then((s) => { setSummary(s); setAlloc({}); }); else setSummary(null); }, [partyId, isReceipt]);
  const allocTotal = Object.values(alloc).reduce((a, v) => a.plus(Number(v) || 0), D(0));
  const unallocated = D(Number(amount) || 0).minus(allocTotal);
  const autoAllocate = () => {
    let left = D(Number(amount) || 0); const next: Record<string, string> = {};
    for (const o of summary?.open ?? []) { if (left.lte(0)) break; const take = left; const amt = take.gt(o.outstanding) ? D(o.outstanding) : take; next[o.id] = amt.toFixed(2); left = left.minus(amt); }
    setAlloc(next);
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <section className="card space-y-3 p-4">
        <Field label={isReceipt ? "Customer" : "Supplier"} required><Combobox value={partyId} selectedLabel={preset?.name} search={isReceipt ? searchCustomers : searchSuppliers} onChange={(v) => setPartyId(v)} /></Field>
        {summary && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm">Current balance: <strong className="num">{formatMoney(summary.balance)}</strong> {D(summary.balance).lt(0) && <span className="text-success">(advance)</span>}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (Rs)" required><Input type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Date" required><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={isReceipt ? "Money goes into" : "Paid from"}><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>
          <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</Select></Field>
          <Field label="Reference" className="sm:col-span-2" hint="Cheque no. or bank / JazzCash / Easypaisa transaction ID."><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field label="Note" className="sm:col-span-2"><Textarea value={narration} onChange={(e) => setNarration(e.target.value)} /></Field>
        </div>
      </section>
      <section className="card p-4">
        <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">Which bills is this money for? (optional)</h2>{(summary?.open.length ?? 0) > 0 && <Button size="sm" variant="secondary" type="button" onClick={autoAllocate}>Oldest first</Button>}</div>
        {!summary ? <p className="text-sm text-muted">Choose the customer or supplier to see unpaid bills.</p> : summary.open.length === 0 ? <p className="text-sm text-muted">No unpaid bills. This money goes to the {isReceipt ? "customer" : "supplier"} balance (if it is more than the balance, it is kept as an advance).</p> : (
          <ul className="divide-y divide-line">
            {summary.open.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                <span><strong>{o.number}</strong> <span className="text-muted">{formatDate(o.date)} · due {formatMoney(o.outstanding)}</span></span>
                <Input aria-label={`Allocate to ${o.number}`} type="number" min="0" max={o.outstanding} step="0.01" className="h-8 w-28" value={alloc[o.id] ?? ""} onChange={(e) => setAlloc({ ...alloc, [o.id]: e.target.value })} />
              </li>
            ))}
          </ul>
        )}
        <dl className="num mt-3 space-y-1 border-t border-line pt-2 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Linked to bills</dt><dd>{formatMoney(allocTotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Not linked to a bill (goes to the balance)</dt><dd className={unallocated.lt(0) ? "text-danger" : ""}>{formatMoney(unallocated)}</dd></div>
          {summary && <div className="flex justify-between font-bold"><dt>Balance after</dt><dd>{formatMoney(D(summary.balance).minus(Number(amount) || 0))}</dd></div>}
        </dl>
        {err && <p className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{err}</p>}
        <Button className="mt-4 w-full" size="lg" disabled={pending || !partyId || !(Number(amount) > 0) || unallocated.lt(0)} onClick={() => start(async () => {
          const res = await postPaymentAction({ idempotencyKey: idem, kind, partyId: partyId!, date, amount: Number(amount), method, moneyAccountId: accountId, reference: reference || null, narration: narration || null,
            allocations: Object.entries(alloc).filter(([, v]) => Number(v) > 0).map(([documentId, v]) => ({ documentId, amount: Number(v) })) });
          if (res.ok) { toast("success", `${res.data.number} recorded.`); router.push(`/payments/${res.data.id}`); } else { setErr(res.error); toast("error", res.error); }
        })}>{pending && <Loader2 className="size-4 animate-spin" />}{isReceipt ? "Save money received" : "Save payment"}</Button>
        <p className="mt-2 text-center text-[11px] text-muted">{isReceipt ? "Money received lowers the customer's balance. It is not profit." : "Paying a supplier lowers what you have to pay. It is not an expense."}</p>
      </section>
    </div>
  );
}
