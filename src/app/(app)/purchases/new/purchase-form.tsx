"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { Combobox } from "@/components/client/combobox";
import { useToast } from "@/components/client/toast";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { allocate, D, formatMoney, round2, sum } from "@/lib/money";
import { searchSuppliers, searchVariants, variantDetail, partySummary } from "../../lookup-actions";
import { postPurchaseAction, correctPurchaseAction } from "../actions";

type Detail = NonNullable<Awaited<ReturnType<typeof variantDetail>>>;
type Line = { key: string; variantId: string | null; label?: string; detail?: Detail; unitId: string; quantity: string; rate: string; discount: string; batchNo: string; expiryDate: string; mfgDate: string; saleRate: string };
export type PurchaseInitial = { supplierId: string; supplierLabel: string; date: string; supplierInvoiceNo: string; paymentType: "cash" | "credit" | "partial"; invoiceDiscount: string; tax: string; freight: string; freightTreatment: "capitalize" | "expense"; freightOnSupplierBill: boolean; freightAccountId: string; paid: string; accountId: string; method: string; notes: string; lines: Omit<Line, "key" | "detail">[] };
const key = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()));
const blank = (): Line => ({ key: key(), variantId: null, unitId: "", quantity: "", rate: "", discount: "0", batchNo: "", expiryDate: "", mfgDate: "", saleRate: "" });

export function PurchaseForm({ accounts, methods, today, taxEnabled, initial, correction, presetSupplier }: {
  accounts: { value: string; label: string; isDefault: boolean }[]; methods: { code: string; name: string }[]; today: string; taxEnabled: boolean;
  initial?: PurchaseInitial; correction?: { id: string; number: string }; presetSupplier?: { id: string; name: string };
}) {
  const toast = useToast();
  const router = useRouter();
  const defAcc = accounts.find((a) => a.isDefault)?.value ?? accounts[0]?.value ?? "";
  const [supplierId, setSupplierId] = useState<string | null>(initial?.supplierId ?? presetSupplier?.id ?? null);
  const [supplierLabel, setSupplierLabel] = useState(initial?.supplierLabel ?? presetSupplier?.name ?? "");
  const [balance, setBalance] = useState<string | null>(null);
  const [date, setDate] = useState(initial?.date ?? today);
  const [invNo, setInvNo] = useState(initial?.supplierInvoiceNo ?? "");
  const [paymentType, setPaymentType] = useState<"cash" | "credit" | "partial">(initial?.paymentType ?? "credit");
  const [lines, setLines] = useState<Line[]>(initial?.lines.map((l) => ({ ...l, key: key() })) ?? [blank()]);
  const [invoiceDiscount, setInvoiceDiscount] = useState(initial?.invoiceDiscount ?? "0");
  const [tax, setTax] = useState(initial?.tax ?? "0");
  const [freight, setFreight] = useState(initial?.freight ?? "0");
  const [freightTreatment, setFreightTreatment] = useState<"capitalize" | "expense">(initial?.freightTreatment ?? "capitalize");
  const [freightOnBill, setFreightOnBill] = useState(initial?.freightOnSupplierBill ?? false);
  const [freightAccountId, setFreightAccountId] = useState(initial?.freightAccountId || defAcc);
  const [paid, setPaid] = useState(initial?.paid ?? "0");
  const [accountId, setAccountId] = useState(initial?.accountId || defAcc);
  const [method, setMethod] = useState(initial?.method ?? "cash");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [reason, setReason] = useState("");
  const [idem, setIdem] = useState(key);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);

  useEffect(() => {
    (async () => {
      const filled = await Promise.all(lines.map(async (l) => (l.variantId && !l.detail ? { ...l, detail: (await variantDetail(l.variantId, null)) ?? undefined } : l)));
      if (filled.some((l, i) => l !== lines[i])) setLines(filled);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const upd = (k: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const calc = useMemo(() => {
    const ls = lines.filter((l) => l.variantId).map((l) => { const gross = round2(D(Number(l.quantity) || 0).mul(Number(l.rate) || 0)); const net = gross.minus(round2(Number(l.discount) || 0)); return { gross, net }; });
    const subtotal = sum(ls.map((l) => l.net));
    const fr = round2(Number(freight) || 0);
    const total = subtotal.minus(round2(Number(invoiceDiscount) || 0)).plus(round2(Number(tax) || 0)).plus(freightOnBill ? fr : 0);
    const capital = freightTreatment === "capitalize" ? allocate(fr, ls.map((l) => l.net)) : ls.map(() => D(0));
    return { subtotal, total, freight: fr, capital };
  }, [lines, invoiceDiscount, tax, freight, freightOnBill, freightTreatment]);

  const effPaid = paymentType === "cash" ? calc.total : paymentType === "credit" ? D(0) : D(Number(paid) || 0);
  const issues: string[] = [];
  if (!supplierId) issues.push("Choose the supplier.");
  if (!lines.some((l) => l.variantId)) issues.push("Add at least one medicine.");
  lines.forEach((l, i) => { if (l.variantId && (!l.batchNo.trim() || !(Number(l.quantity) > 0))) issues.push(`Medicine ${i + 1}: batch number and quantity are required.`); if (l.expiryDate && l.expiryDate <= date) issues.push(`Line ${i + 1}: expiry must be after the purchase date.`); });
  if (paymentType === "partial" && (effPaid.lte(0) || effPaid.gte(calc.total))) issues.push("Part payment must be more than zero and less than the total.");
  if (correction && reason.trim().length < 3) issues.push("Give a reason for this correction.");

  function submit() {
    setError(null);
    const payload = {
      idempotencyKey: idem, supplierId: supplierId!, date, supplierInvoiceNo: invNo || undefined, paymentType,
      lines: lines.filter((l) => l.variantId).map((l) => ({ variantId: l.variantId!, unitId: l.unitId, quantity: Number(l.quantity), rate: Number(l.rate) || 0, discount: Number(l.discount) || 0, batchNo: l.batchNo.trim(), expiryDate: l.expiryDate || null, mfgDate: l.mfgDate || null, saleRate: l.saleRate ? Number(l.saleRate) / Number(l.detail?.units.find((u) => u.unitId === l.unitId)?.factor ?? 1) : null })),
      invoiceDiscount: Number(invoiceDiscount) || 0, tax: Number(tax) || 0, freight: Number(freight) || 0, freightTreatment, freightOnSupplierBill: freightOnBill, freightAccountId: calc.freight.gt(0) && !freightOnBill ? freightAccountId : null,
      payment: { amount: Number(effPaid.toFixed(2)), moneyAccountId: effPaid.gt(0) ? accountId : null, method, reference: reference || undefined }, notes: notes || undefined,
    };
    start(async () => {
      const r = correction ? await correctPurchaseAction(correction.id, reason, payload) : await postPurchaseAction(payload);
      if (r.ok) { const d = r.data as { id: string; number: string }; setDone(d); toast("success", `Stock added (${d.number}).`); router.refresh(); }
      else { setError(r.error); toast("error", r.error); }
    });
  }

  if (done) return (
    <div className="card mx-auto max-w-lg p-6 text-center">
      <CheckCircle2 className="mx-auto mb-2 size-10 text-success" />
      <p className="text-lg font-bold">Stock added · {done.number}</p>
      <p className="text-sm text-muted">The medicines are now in stock and the supplier balance is updated.</p>
      <div className="mt-4 flex justify-center gap-2">
        <Link className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm font-semibold" href={`/purchases/${done.id}`}>Open purchase</Link>
        <Button onClick={() => { setDone(null); setLines([blank()]); setIdem(key()); setInvNo(""); setFreight("0"); setPaid("0"); setInvoiceDiscount("0"); setTax("0"); }}>Add more stock</Button>
      </div>
    </div>
  );

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
      <div className="space-y-4">
        <section className="card grid gap-3 p-4 md:grid-cols-4">
          <Field label="Supplier" required className="md:col-span-2"><Combobox value={supplierId} selectedLabel={supplierLabel} search={searchSuppliers} onChange={async (v, o) => { setSupplierId(v); setSupplierLabel(o?.label ?? ""); if (v) { const s = await partySummary("supplier", v); setBalance(s?.balance ?? null); } }} /></Field>
          <Field label="Purchase date" required><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Supplier's bill no."><Input value={invNo} onChange={(e) => setInvNo(e.target.value)} /></Field>
          {balance !== null && <p className="text-sm md:col-span-4">Old balance to pay this supplier: <strong className="num">{formatMoney(balance)}</strong></p>}
        </section>
        <section className="card">
          <header className="flex items-center justify-between border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Medicines received</h2><Button size="sm" variant="secondary" type="button" onClick={() => setLines((l) => [...l, blank()])}><Plus className="size-4" />Add another medicine</Button></header>
          <div className="divide-y divide-line">
            {lines.map((l, i) => {
              const unit = l.detail?.units.find((u) => u.unitId === l.unitId);
              const net = (Number(l.quantity) || 0) * (Number(l.rate) || 0) - (Number(l.discount) || 0);
              const idx = lines.filter((x) => x.variantId).indexOf(l);
              const fr = idx >= 0 ? calc.capital[idx] : D(0);
              return (
                <div key={l.key} className="p-4">
                  <div className="grid gap-2 md:grid-cols-[minmax(150px,1fr)_110px_80px_100px_auto]">
                    <Field label={`Medicine ${i + 1}`}><Combobox value={l.variantId} selectedLabel={l.label} search={(q) => searchVariants(q, "purchase")} onChange={async (v, o) => {
                      if (!v) return upd(l.key, { variantId: null });
                      const d = await variantDetail(v, null);
                      if (d) upd(l.key, { variantId: v, label: o?.label, detail: d, unitId: d.baseUnitId, rate: d.defaultPurchaseRate ? String(Number(d.defaultPurchaseRate)) : "", saleRate: d.prices[d.baseUnitId]?.rate ?? "" });
                    }} /></Field>
                    <Field label="Unit"><Select value={l.unitId} disabled={!l.detail} onChange={(e) => upd(l.key, { unitId: e.target.value })}>{l.detail?.units.filter((u) => u.forPurchase).map((u) => <option key={u.unitId} value={u.unitId}>{u.name}{u.factor !== "1" ? ` (×${Number(u.factor)})` : ""}</option>)}</Select></Field>
                    <Field label="Quantity"><Input type="number" min="0" step={unit?.allowsFraction ? "any" : "1"} value={l.quantity} onChange={(e) => upd(l.key, { quantity: e.target.value })} /></Field>
                    <Field label="Buying rate (Rs)"><Input type="number" min="0" step="0.01" value={l.rate} onChange={(e) => upd(l.key, { rate: e.target.value })} /></Field>
                    <div className="flex items-end justify-between gap-2 md:justify-end"><div className="pb-2 text-right"><p className="text-[11px] text-muted">Final</p><p className="num whitespace-nowrap text-sm font-bold">{formatMoney(net)}</p></div>
                      {lines.length > 1 && <Button type="button" variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="size-4 text-danger" /></Button>}</div>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <Field label="Batch no." required><Input value={l.batchNo} onChange={(e) => upd(l.key, { batchNo: e.target.value })} /></Field>
                    <Field label="Expiry"><Input type="date" min={date} value={l.expiryDate} onChange={(e) => upd(l.key, { expiryDate: e.target.value })} /></Field>
                                        <Field label={`Selling rate per ${unit?.name ?? "unit"}`} hint={fr.gt(0) ? `Capitalized freight on this line: ${formatMoney(fr)}` : undefined}><Input type="number" min="0" step="0.01" value={l.saleRate} onChange={(e) => upd(l.key, { saleRate: e.target.value })} /></Field>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        <section className="card grid gap-3 p-4 md:grid-cols-2">
          <Field label="Notes" className="md:col-span-2"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {correction && <Field label={`Reason for correcting ${correction.number}`} required className="md:col-span-2" hint="Blocked automatically if stock from this purchase was already sold or adjusted."><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        </section>
      </div>
      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <details className="card space-y-2.5 p-4" open={Number(invoiceDiscount) > 0 || Number(tax) > 0 || Number(freight) > 0 || undefined}>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Discount, tax or freight (optional)</summary>
          <div className="mt-2.5 space-y-2.5">
          <Field label="Discount on whole bill (Rs)"><Input type="number" min="0" step="0.01" value={invoiceDiscount} onChange={(e) => setInvoiceDiscount(e.target.value)} /></Field>
          {taxEnabled && <Field label="Tax on purchase (Rs)" hint="Added to stock cost."><Input type="number" min="0" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} /></Field>}
          <Field label="Freight / bilty (Rs)"><Input type="number" min="0" step="0.01" value={freight} onChange={(e) => setFreight(e.target.value)} /></Field>
          {calc.freight.gt(0) && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-2.5 text-sm">
              <fieldset><legend className="label">Treat freight as</legend>
                <label className="flex items-center gap-2"><input type="radio" checked={freightTreatment === "capitalize"} onChange={() => setFreightTreatment("capitalize")} />Add to buying cost of the medicines</label>
                <label className="flex items-center gap-2"><input type="radio" checked={freightTreatment === "expense"} onChange={() => setFreightTreatment("expense")} />Shop expense (Bilty / Freight)</label>
              </fieldset>
              <label className="flex items-center gap-2"><input type="checkbox" checked={freightOnBill} onChange={(e) => setFreightOnBill(e.target.checked)} />Included in supplier&apos;s bill</label>
              {!freightOnBill && <Field label="Freight paid from"><Select value={freightAccountId} onChange={(e) => setFreightAccountId(e.target.value)}>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>}
              <p className="text-xs text-muted">Freight is recorded once — either in stock cost or as an expense, never both.</p>
            </div>
          )}
          </div>
        </details>
        <section className="card space-y-2.5 p-4">
          <h2 className="text-sm font-semibold">Did you pay the supplier?</h2>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Payment type">
            {(["cash", "credit", "partial"] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={paymentType === t} onClick={() => setPaymentType(t)} className={`rounded-md py-1.5 text-sm font-semibold ${paymentType === t ? "bg-white text-primary shadow-sm" : "text-slate-600"}`}>{({ cash: "Cash", credit: "Credit", partial: "Part paid" } as const)[t]}</button>)}
          </div>
          {paymentType !== "credit" && (<>
            <Field label="Amount paid now"><Input type="number" min="0" step="0.01" value={paymentType === "cash" ? calc.total.toFixed(2) : paid} readOnly={paymentType === "cash"} onChange={(e) => setPaid(e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From account"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>
              <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</Select></Field>
            </div>
            {method !== "cash" && <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>}
          </>)}
          <dl className="num space-y-1 border-t border-line pt-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{formatMoney(calc.subtotal)}</dd></div>
            <div className="flex justify-between font-bold"><dt>Total to pay supplier</dt><dd>{formatMoney(calc.total)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Paid now</dt><dd>{formatMoney(effPaid)}</dd></div>
            <div className="flex justify-between rounded-lg bg-navy px-3 py-2 font-bold text-white"><dt>Still owed to supplier</dt><dd>{formatMoney(calc.total.minus(effPaid))}</dd></div>
          </dl>
          {issues.length > 0 && <ul className="space-y-1 text-xs text-warning">{issues.map((x) => <li key={x} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{x}</li>)}</ul>}
          {error && <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{error}</p>}
          <Button size="lg" className="w-full" disabled={pending || issues.length > 0} onClick={submit}>{pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}{correction ? "Save correction" : "Save purchase & add stock"}</Button>
        </section>
      </aside>
    </div>
  );
}
