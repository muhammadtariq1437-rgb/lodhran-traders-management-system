"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileText, Loader2, MessageCircle, Plus, Printer, Trash2, UserPlus, X } from "lucide-react";
import { Combobox, type Option } from "@/components/client/combobox";
import { Dialog } from "@/components/client/dialog";
import { useToast } from "@/components/client/toast";
import { Badge, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { computeSale } from "@/lib/invoice-math";
import { formatMoney, D } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { searchCustomers, searchVariants, variantDetail, partySummary } from "../lookup-actions";
import { postSaleAction, correctSaleAction, quickCustomerAction } from "../sales/actions";

type Detail = NonNullable<Awaited<ReturnType<typeof variantDetail>>>;
type Alloc = { batchId: string | null; quantity: string };
type Line = { key: string; variantId: string | null; label?: string; detail?: Detail; unitId: string; quantity: string; rate: string; discount: string; priceReason: string; allocations: Alloc[] };
type Account = { value: string; label: string; type: string; isDefault: boolean };
export type PosInitial = {
  customerId: string; customerLabel: string; date: string; saleType: "cash" | "credit" | "partial"; invoiceDiscount: string; taxPercent: string;
  paid: string; accountId: string; method: string; reference: string; receivedFrom: string; narration: string; stockOverrideReason: string;
  lines: { variantId: string; label: string; unitId: string; quantity: string; rate: string; discount: string; priceReason: string; allocations: Alloc[] }[];
};

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now() + Math.random()));
const emptyLine = (): Line => ({ key: newKey(), variantId: null, unitId: "", quantity: "1", rate: "", discount: "0", priceReason: "", allocations: [] });

export function PosForm({ walkIn, accounts, methods, tax, perms, today, correction, initial, userKey, released = {} }: {
  walkIn: { id: string; name: string }; accounts: Account[]; methods: { code: string; name: string }[]; tax: { enabled: boolean; label: string; rate: number };
  perms: { priceOverride: boolean; stockOverride: boolean; createCustomer: boolean; seeCost: boolean }; today: string; userKey: string;
  correction?: { id: string; number: string }; initial?: PosInitial; released?: Record<string, number>;
}) {
  const toast = useToast();
  const router = useRouter();
  const draftKey = `lt.pos.draft.${userKey}`;
  const [customerId, setCustomerId] = useState<string>(initial?.customerId ?? walkIn.id);
  const [customerLabel, setCustomerLabel] = useState(initial?.customerLabel ?? walkIn.name);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof partySummary>>>(null);
  const [date, setDate] = useState(initial?.date ?? today);
  const [saleType, setSaleType] = useState<"cash" | "credit" | "partial">(initial?.saleType ?? "cash");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [invoiceDiscount, setInvoiceDiscount] = useState(initial?.invoiceDiscount ?? "0");
  const [taxPercent, setTaxPercent] = useState(initial?.taxPercent ?? (tax.enabled ? String(tax.rate) : "0"));
  const [paid, setPaid] = useState(initial?.paid ?? "0");
  const [accountId, setAccountId] = useState(initial?.accountId ?? accounts.find((a) => a.isDefault)?.value ?? accounts[0]?.value ?? "");
  const [method, setMethod] = useState(initial?.method ?? "cash");
  const [reference, setReference] = useState(initial?.reference ?? "");
  const [receivedFrom, setReceivedFrom] = useState(initial?.receivedFrom ?? "");
  const [narration, setNarration] = useState(initial?.narration ?? "");
  const [overrideReason, setOverrideReason] = useState(initial?.stockOverrideReason ?? "");
  const [correctionReason, setCorrectionReason] = useState("");
  const [idem, setIdem] = useState(newKey);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { id: string; number: string; total: string; grand: string }>(null);
  const [newCust, setNewCust] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [showBillDisc, setShowBillDisc] = useState(false);

  // Load prefilled lines (correction) or a saved draft
  useEffect(() => {
    (async () => {
      let src = initial?.lines;
      if (!src && !correction) {
        try {
          const raw = localStorage.getItem(draftKey);
          if (raw) {
            const d = JSON.parse(raw);
            if (d?.lines?.length && d.date) {
              src = d.lines; setCustomerId(d.customerId); setCustomerLabel(d.customerLabel); setInvoiceDiscount(d.invoiceDiscount ?? "0"); setNarration(d.narration ?? "");
              toast("info", "Your unsaved bill was brought back. Press Clear bill to start a new one.");
            }
          }
        } catch { /* ignore unreadable draft */ }
      }
      if (src?.length) {
        const loaded: Line[] = [];
        for (const l of src) {
          if (!l.variantId) continue;
          const detail = withReleased(await variantDetail(l.variantId, customerId ?? null, date));
          loaded.push({ key: newKey(), variantId: l.variantId, label: l.label, detail, unitId: l.unitId, quantity: l.quantity, rate: l.rate, discount: l.discount, priceReason: l.priceReason ?? "", allocations: l.allocations ?? [] });
        }
        if (loaded.length) setLines(loaded);
      }
      setDraftLoaded(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the draft (browser-only convenience; never authoritative)
  useEffect(() => {
    if (!draftLoaded || correction) return;
    const meaningful = lines.some((l) => l.variantId);
    try {
      if (meaningful) localStorage.setItem(draftKey, JSON.stringify({ date, customerId, customerLabel, invoiceDiscount, narration, lines: lines.filter((l) => l.variantId).map((l) => ({ variantId: l.variantId, label: l.label, unitId: l.unitId, quantity: l.quantity, rate: l.rate, discount: l.discount, priceReason: l.priceReason, allocations: l.allocations })) }));
      else localStorage.removeItem(draftKey);
    } catch { /* storage unavailable */ }
  }, [lines, customerId, customerLabel, invoiceDiscount, narration, date, draftLoaded, draftKey, correction]);

  useEffect(() => { partySummary("customer", customerId).then(setSummary); }, [customerId]);

  const calc = useMemo(() => {
    try {
      return computeSale({
        lines: lines.filter((l) => l.variantId).map((l) => ({ quantity: Number(l.quantity) || 0, rate: Number(l.rate) || 0, discount: Number(l.discount) || 0 })),
        invoiceDiscount: Number(invoiceDiscount) || 0, taxPercent: Number(taxPercent) || 0, paid: Number(paid) || 0, previousBalance: summary?.balance ?? "0",
      });
    } catch (e) { return { error: (e as Error).message } as const; }
  }, [lines, invoiceDiscount, taxPercent, paid, summary]);
  const total = "error" in calc ? D(0) : calc.total;

  // Keep payment consistent with the chosen sale type
  useEffect(() => {
    if (saleType === "cash") setPaid(total.toFixed(2));
    if (saleType === "credit") setPaid("0");
  }, [saleType, total]);

  const walkInSelected = customerId === walkIn.id || summary?.walkIn;
  useEffect(() => { if (walkInSelected && saleType !== "cash") setSaleType("cash"); }, [walkInSelected, saleType]);

  const updateLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const withReleased = useCallback((d: Detail | null): Detail | undefined => d ? { ...d, batches: d.batches.map((b) => ({ ...b, available: String(Number(b.available) + (released[b.id] ?? 0)) })) } : undefined, [released]);

  const pickVariant = useCallback(async (key: string, variantId: string | null, opt: Option | null) => {
    if (!variantId) return updateLine(key, { variantId: null, detail: undefined });
    const detail = withReleased(await variantDetail(variantId, customerId, date));
    if (!detail) return;
    const unitId = detail.baseUnitId;
    const price = detail.prices[unitId]?.rate ?? "";
    updateLine(key, { variantId, label: opt?.label, detail, unitId, rate: price ?? "", allocations: [], priceReason: "" });
  }, [customerId, date, withReleased]);

  // Re-price lines when the customer changes (customer-specific prices)
  useEffect(() => {
    (async () => {
      const updated = await Promise.all(lines.map(async (l) => {
        if (!l.variantId) return l;
        const detail = withReleased(await variantDetail(l.variantId, customerId, date));
        if (!detail) return l;
        const std = detail.prices[l.unitId]?.rate;
        return { ...l, detail, rate: l.priceReason ? l.rate : std ?? l.rate };
      }));
      setLines(updated);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  const issues: string[] = [];
  let needsOverride = false;
  for (const [i, l] of lines.entries()) {
    if (!l.variantId) continue;
    const name = `Medicine ${i + 1}`;
    const factor = Number(l.detail?.units.find((u) => u.unitId === l.unitId)?.factor ?? 1);
    const allocSum = l.allocations.reduce((a, x) => a + (Number(x.quantity) || 0), 0);
    if (!(Number(l.quantity) > 0)) issues.push(`${name}: enter the quantity.`);
    else if (l.allocations.length === 0) issues.push(`${name}: choose the batch.`);
    else if (Math.abs(allocSum - (Number(l.quantity) || 0)) > 1e-9) issues.push(`${name}: batch quantities (${allocSum}) must equal ${l.quantity}.`);
    for (const a of l.allocations) {
      if (a.batchId === null) { needsOverride = true; continue; }
      const b = l.detail?.batches.find((x) => x.id === a.batchId);
      if (b && Number(a.quantity) * factor > Number(b.available)) needsOverride = true;
    }
    const std = l.detail?.prices[l.unitId]?.rate;
    if (std == null || Number(std).toFixed(2) !== (Number(l.rate) || 0).toFixed(2)) {
      if (!perms.priceOverride) issues.push(`${name}: ${std == null ? "this medicine has no rate yet — set it on the Medicines page." : `rate must be ${std}.`}`);
      else if (l.priceReason.trim().length < 3) issues.push(`${name}: write why the rate is different.`);
    }
  }
  if (needsOverride && !perms.stockOverride) issues.push("Not enough stock in the chosen batch.");
  if (needsOverride && perms.stockOverride && overrideReason.trim().length < 3) issues.push("Write why you are selling more than the stock shows.");
  if (!lines.some((l) => l.variantId)) issues.push("Choose a medicine to start the bill.");
  if (correction && correctionReason.trim().length < 3) issues.push("Give a reason for this correction.");

  const creditWarn = Number(summary?.creditLimit) > 0 && summary?.creditLimit && !("error" in calc) && calc.grandBalance.gt(D(summary.creditLimit));

  function submit() {
    setError(null);
    const payload = {
      idempotencyKey: idem, customerId, date, saleType,
      lines: lines.filter((l) => l.variantId).map((l) => ({
        variantId: l.variantId!, unitId: l.unitId, quantity: Number(l.quantity), rate: Number(l.rate), discount: Number(l.discount) || 0,
        priceOverrideReason: l.priceReason || null, allocations: l.allocations.map((a) => ({ batchId: a.batchId, quantity: Number(a.quantity) })),
      })),
      invoiceDiscount: Number(invoiceDiscount) || 0, taxPercent: Number(taxPercent) || 0,
      payment: { amount: Number(paid) || 0, moneyAccountId: accountId || null, method, reference: reference || undefined },
      stockOverrideReason: needsOverride ? overrideReason : null, receivedFrom: receivedFrom || null, narration: narration || null,
    };
    start(async () => {
      const res = correction ? await correctSaleAction(correction.id, correctionReason, payload) : await postSaleAction(payload);
      if (res.ok) {
        const d = res.data as { id: string; number: string; total?: string; grandBalance?: string };
        try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
        if (correction) {
          // The old bill is now "corrected", so this page can no longer edit it: open the new bill instead.
          toast("success", `Corrected bill ${d.number} saved. The old bill ${correction.number} is kept as corrected.`);
          router.replace(`/sales/${d.id}`);
          return;
        }
        setDone({ id: d.id, number: d.number, total: d.total ?? "", grand: d.grandBalance ?? "" });
        toast("success", `Bill ${d.number} saved.`);
        router.refresh();
      } else { setError(res.error); toast("error", res.error); }
    });
  }

  function reset() {
    setLines([emptyLine()]); setInvoiceDiscount("0"); setPaid("0"); setSaleType("cash"); setReference(""); setReceivedFrom(""); setNarration("");
    setOverrideReason(""); setCustomerId(walkIn.id); setCustomerLabel(walkIn.name); setIdem(newKey()); setDone(null); setError(null);
    setShowBillDisc(false); try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
      <div className="space-y-4">
        {/* Customer & header */}
        <section className="card p-4">
          <div className="grid gap-3 md:grid-cols-[1fr_170px]">
            <Field label="Customer" required htmlFor="pos-customer">
              <div className="flex gap-2">
                <Combobox id="pos-customer" className="flex-1" value={customerId} selectedLabel={customerLabel} search={searchCustomers} placeholder="Search name, code, phone…"
                  onChange={(v, o) => { if (v) { setCustomerId(v); setCustomerLabel(o?.label ?? ""); } }} />
                {perms.createCustomer && <Button type="button" variant="secondary" onClick={() => setNewCust(true)} aria-label="New customer"><UserPlus className="size-4" /></Button>}
              </div>
            </Field>
            <Field label="Date" htmlFor="pos-date"><Input id="pos-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          {summary && (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span>Old balance: <strong className={`num ${D(summary.balance).gt(0) ? "text-ink" : D(summary.balance).lt(0) ? "text-success" : ""}`}>{formatMoney(summary.balance)}</strong> {D(summary.balance).lt(0) && <Badge tone="success">advance</Badge>}</span>
              {Number(summary.creditLimit) > 0 && <span>Credit limit: <strong className="num">{formatMoney(summary.creditLimit)}</strong></span>}
              {summary.open.length > 0 && <span className="text-muted">{summary.open.length} unpaid bill(s)</span>}
              {summary.walkIn && <Badge tone="info">Walk-in: cash only</Badge>}
            </div>
          )}
        </section>

        {/* Lines */}
        <section className="card">
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Medicines on this bill</h2>
            <div className="flex gap-2">
              {!correction && (lines.some((l) => l.variantId) || customerId !== walkIn.id) && <Button type="button" size="sm" variant="ghost" onClick={reset}><X className="size-4" />Clear bill</Button>}
              <Button type="button" size="sm" variant="secondary" onClick={() => setLines((l) => [...l, emptyLine()])}><Plus className="size-4" />Add another medicine</Button>
            </div>
          </header>
          <div className="divide-y divide-line">
            {lines.map((l, idx) => (
              <SaleLine key={l.key} idx={idx} line={l} date={date} perms={perms}
                onPick={(v, o) => pickVariant(l.key, v, o)} onChange={(patch) => updateLine(l.key, patch)}
                onRemove={lines.length > 1 ? () => setLines((ls) => ls.filter((x) => x.key !== l.key)) : undefined} />
            ))}
          </div>
        </section>

        <details className="card p-4" open={needsOverride || !!correction || !!receivedFrom || !!narration}>
          <summary className="cursor-pointer text-sm font-semibold text-primary">More details (optional): received from, note on bill</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
          <Field label="Received from" htmlFor="pos-rf"><Input id="pos-rf" value={receivedFrom} onChange={(e) => setReceivedFrom(e.target.value)} placeholder="Person who paid / collected" /></Field>
          <Field label="Note" htmlFor="pos-narr"><Input id="pos-narr" value={narration} onChange={(e) => setNarration(e.target.value)} placeholder="Optional note printed on the bill" /></Field>
          {needsOverride && perms.stockOverride && (
            <Field className="md:col-span-2" label="Why are you selling more than the stock?" required htmlFor="pos-ovr" hint="This will be listed on the Sold without stock page so you can fix it later. Expired batches can never be sold.">
              <Input id="pos-ovr" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
            </Field>
          )}
          {correction && (
            <Field className="md:col-span-2" label={`Reason for correcting ${correction.number}`} required htmlFor="pos-corr" hint="The old bill is kept as cancelled and the new bill replaces it.">
              <Textarea id="pos-corr" value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} />
            </Field>
          )}
          </div>
        </details>
      </div>

      {/* Summary */}
      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">How is the customer paying?</h2>
          <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Sale type">
            {(["cash", "credit", "partial"] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={saleType === t} disabled={walkInSelected && t !== "cash"}
                onClick={() => setSaleType(t)} className={`rounded-md py-1.5 text-sm font-semibold transition disabled:opacity-40 ${saleType === t ? "bg-white text-primary shadow-sm" : "text-slate-600"}`}>{({ cash: "Cash", credit: "Credit", partial: "Part paid" } as const)[t]}</button>
            ))}
          </div>
          <div className="space-y-2.5">
            {Number(invoiceDiscount) > 0 || showBillDisc ? <Field label="Discount on whole bill (Rs)" htmlFor="pos-disc"><Input id="pos-disc" type="number" min="0" step="0.01" inputMode="decimal" value={invoiceDiscount} onChange={(e) => setInvoiceDiscount(e.target.value)} /></Field>
              : <button type="button" className="link text-sm" onClick={() => setShowBillDisc(true)}>+ discount on whole bill</button>}
            {tax.enabled && <Field label={`${tax.label} %`} htmlFor="pos-tax"><Input id="pos-tax" type="number" min="0" max="100" step="0.01" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} /></Field>}
            {saleType !== "credit" && (
              <>
                <Field label={saleType === "cash" ? "Cash received (Rs)" : "Amount paid now (Rs)"} htmlFor="pos-paid"><Input id="pos-paid" type="number" min="0" step="0.01" inputMode="decimal" value={paid} readOnly={saleType === "cash"} onChange={(e) => setPaid(e.target.value)} /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Into account" htmlFor="pos-acc"><Select id="pos-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>
                  <Field label="Method" htmlFor="pos-method"><Select id="pos-method" value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</Select></Field>
                </div>
                {method !== "cash" && <Field label="Reference" htmlFor="pos-ref"><Input id="pos-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Cheque / transaction ID" /></Field>}
              </>
            )}
          </div>
        </section>
        <section className="card p-4">
          {"error" in calc ? <p className="text-sm text-danger">{calc.error}</p> : (
            <dl className="num space-y-1.5 text-sm">
              <Row k="Medicines total" v={formatMoney(calc.grossTotal)} />
              {calc.lineDiscountTotal.gt(0) && <Row k="Line discounts" v={`−${formatMoney(calc.lineDiscountTotal)}`} />}
              <Row k="Subtotal" v={formatMoney(calc.subtotal)} />
              {calc.invoiceDiscount.gt(0) && <Row k="Discount on whole bill" v={`−${formatMoney(calc.invoiceDiscount)}`} />}
              {calc.tax.gt(0) && <Row k={tax.label} v={formatMoney(calc.tax)} />}
              <Row k="Bill total" v={formatMoney(calc.total)} strong />
              <Row k="Paid now" v={formatMoney(calc.paid)} />
              <Row k="Left to pay on this bill" v={formatMoney(calc.invoiceBalance)} />
              <Row k="Old balance" v={formatMoney(calc.previousBalance)} />
              <div className="mt-2 flex items-center justify-between rounded-lg bg-navy px-3 py-2.5 text-white">
                <dt className="text-xs font-semibold uppercase tracking-wide">Total balance</dt><dd className="text-lg font-bold">{formatMoney(calc.grandBalance)}</dd>
              </div>
            </dl>
          )}
          {creditWarn && <p className="mt-2 flex items-center gap-1.5 text-xs text-warning"><AlertTriangle className="size-3.5" />Total balance is more than this customer&apos;s credit limit.</p>}
          {issues.length > 0 && <ul className="mt-3 space-y-1 text-xs text-warning">{issues.map((i) => <li key={i} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{i}</li>)}</ul>}
          {error && <p className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{error}</p>}
          <Button type="button" size="lg" className="mt-4 w-full" disabled={pending || issues.length > 0 || "error" in calc} onClick={submit}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}{correction ? "Save corrected bill" : "Save bill"}
          </Button>
          <p className="mt-2 text-center text-[11px] text-muted">Saving updates stock, the customer balance and the cash book together.</p>
        </section>
      </aside>

      <Dialog open={!!done} onClose={reset} title="Bill saved">
        {done && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg bg-success-bg p-3 text-green-900"><CheckCircle2 className="size-6" /><div><p className="font-semibold">{done.number}</p><p className="text-sm">Total {formatMoney(done.total)} · Total balance {formatMoney(done.grand)}</p></div></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <a className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/sale/${done.id}?size=A4`} target="_blank" rel="noopener"><Printer className="size-4" />Print A4</a>
              <a className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/sale/${done.id}?size=A5`} target="_blank" rel="noopener"><FileText className="size-4" />Print small</a>
              <Link className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line text-sm font-semibold hover:bg-slate-50" href={`/sales/${done.id}#share`}><MessageCircle className="size-4" />WhatsApp</Link>
              <Link className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line text-sm font-semibold hover:bg-slate-50" href={`/sales/${done.id}`}>Open bill</Link>
            </div>
            <Button className="w-full" size="lg" onClick={reset}>Make another bill</Button>
          </div>
        )}
      </Dialog>

      <QuickCustomer open={newCust} onClose={() => setNewCust(false)} onCreated={(c) => { setCustomerId(c.id); setCustomerLabel(c.name); setSaleType("credit"); setNewCust(false); }} />
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className={`flex justify-between ${strong ? "border-t border-line pt-1.5 font-bold" : ""}`}><dt className="text-muted">{k}</dt><dd>{v}</dd></div>;
}

function SaleLine({ idx, line, date, perms, onPick, onChange, onRemove }: {
  idx: number; line: Line; date: string; perms: { priceOverride: boolean; stockOverride: boolean; seeCost: boolean };
  onPick: (v: string | null, o: Option | null) => void; onChange: (p: Partial<Line>) => void; onRemove?: () => void;
}) {
  const d = line.detail;
  const unit = d?.units.find((u) => u.unitId === line.unitId);
  const factor = Number(unit?.factor ?? 1);
  const saleUnits = d?.units.filter((u) => u.forSale) ?? [];
  const allocated = line.allocations.reduce((a, x) => a + (Number(x.quantity) || 0), 0);
  const remaining = (Number(line.quantity) || 0) - allocated;
  const std = d?.prices[line.unitId];
  const priceChanged = std?.rate == null || Number(std.rate).toFixed(2) !== (Number(line.rate) || 0).toFixed(2);
  const amount = Math.max(0, (Number(line.quantity) || 0) * (Number(line.rate) || 0) - (Number(line.discount) || 0));
  const [split, setSplit] = useState(line.allocations.length > 1);
  const [showDisc, setShowDisc] = useState(Number(line.discount) > 0);
  const usable = (d?.batches ?? []).filter((b) => !b.expired && b.status === "active" && Number(b.available) > 0);
  const blockedCount = (d?.batches ?? []).length - usable.length;
  const single = !split ? line.allocations[0]?.batchId ?? "" : "";
  const setAlloc = (batchId: string | null, qty: string) => {
    const others = line.allocations.filter((a) => a.batchId !== batchId);
    onChange({ allocations: Number(qty) > 0 ? [...others, { batchId, quantity: qty }] : others });
  };
  const allocFor = (batchId: string | null) => line.allocations.find((a) => a.batchId === batchId)?.quantity ?? "";
  // In simple mode the whole quantity comes from the one batch the user picked.
  const pickSingle = (batchId: string, qty = line.quantity) => onChange({ allocations: batchId ? [{ batchId: batchId === "__none" ? null : batchId, quantity: qty }] : [] });

  return (
    <div className="p-4">
      <div className="grid gap-2 sm:grid-cols-[minmax(180px,1fr)_90px_110px_auto]">
        <Field label={`Medicine ${idx + 1}`}>
          <Combobox value={line.variantId} selectedLabel={line.label} search={(q) => searchVariants(q, "sale")} placeholder="Type medicine name…" onChange={onPick} />
        </Field>
        <Field label={`Quantity${unit ? ` (${unit.name.toLowerCase()})` : ""}`}>
          <Input type="number" inputMode="decimal" min="0" step={unit?.allowsFraction ? "0.001" : "1"} value={line.quantity} className="h-10 text-base font-semibold"
            onChange={(e) => { const qv = e.target.value; onChange({ quantity: qv, ...(!split && single ? { allocations: [{ batchId: single === "__none" ? null : single, quantity: qv }] } : {}) }); }} />
        </Field>
        <Field label="Rate (Rs)">
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={line.rate} readOnly={!perms.priceOverride && std?.rate != null} onChange={(e) => onChange({ rate: e.target.value })} className={`h-10 text-base ${priceChanged && line.variantId ? "border-warning" : ""}`} />
        </Field>
        <div className="flex items-end justify-between gap-2 sm:justify-end">
          <div className="pb-2 text-right"><p className="text-[11px] text-muted">Amount</p><p className="num whitespace-nowrap text-base font-bold">{formatMoney(amount)}</p></div>
          {onRemove && <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove medicine ${idx + 1}`} className="mb-1"><Trash2 className="size-4 text-danger" /></Button>}
        </div>
      </div>

      {d && (
        <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(180px,1fr)_auto] sm:items-end">
          {!split ? (
            <Field htmlFor={`batch-${idx}`} label="Batch" hint={usable.length === 0 ? "No stock of this medicine. Add stock first (Add stock → purchase)." : blockedCount ? `${blockedCount} expired/held batch(es) hidden — they cannot be sold.` : undefined}>
              <Select id={`batch-${idx}`} value={single} onChange={(e) => pickSingle(e.target.value)} className={!single ? "border-accent ring-2 ring-accent/20" : ""}>
                <option value="">— choose batch —</option>
                {usable.map((b) => <option key={b.id} value={b.id}>{b.batchNo} · {Number((Number(b.available) / factor).toFixed(3))} left{b.expiryDate ? ` · exp ${formatDate(b.expiryDate)}` : ""}</option>)}
                {perms.stockOverride && <option value="__none">Sell without stock (needs reason)</option>}
              </Select>
            </Field>
          ) : <div />}
          <div className="flex flex-wrap items-center gap-3 pb-1 text-xs">
            {saleUnits.length > 1 && (
              <label className="flex items-center gap-1">Unit
                <select className="input h-8 w-28" value={line.unitId} onChange={(e) => { const u = e.target.value; onChange({ unitId: u, rate: d.prices[u]?.rate ?? "", allocations: [], priceReason: "" }); setSplit(false); }}>
                  {saleUnits.map((u) => <option key={u.unitId} value={u.unitId}>{u.name}{u.factor !== "1" ? ` (×${Number(u.factor)})` : ""}</option>)}
                </select>
              </label>
            )}
            {!showDisc && <button type="button" className="link" onClick={() => setShowDisc(true)}>+ discount</button>}
            {usable.length > 1 && <button type="button" className="link" onClick={() => { setSplit(!split); onChange({ allocations: [] }); }}>{split ? "use one batch" : "split between batches"}</button>}
          </div>
        </div>
      )}
      {showDisc && <div className="mt-2 w-40"><Field label="Discount on this medicine (Rs)"><Input type="number" min="0" step="0.01" value={line.discount} onChange={(e) => onChange({ discount: e.target.value })} /></Field></div>}
      {line.variantId && priceChanged && perms.priceOverride && (
        <div className="mt-2 grid gap-2 md:grid-cols-[1fr_2fr]">
          <p className="text-xs text-warning">Usual rate {std?.rate ? formatMoney(std.rate) : "not set"}. Write why the rate is different.</p>
          <Input placeholder="Reason for different rate" value={line.priceReason} onChange={(e) => onChange({ priceReason: e.target.value })} aria-label="Reason for different rate" />
        </div>
      )}
      {d && split && (
        <div className="mt-3 rounded-lg border border-line">
          <div className="flex items-center justify-between border-b border-line bg-slate-50 px-3 py-1.5 text-xs">
            <span className="font-semibold text-slate-600">Quantity from each batch</span>
            <span className={`num font-semibold ${Math.abs(remaining) < 1e-9 ? "text-success" : "text-warning"}`}>{Math.abs(remaining) < 1e-9 ? "Done" : `${remaining > 0 ? remaining : 0} still to choose`}</span>
          </div>
          <ul className="divide-y divide-line">
            {usable.map((b) => {
              const availInUnit = Number(b.available) / factor;
              const val = allocFor(b.id);
              return (
                <li key={b.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 px-3 py-1.5 text-sm">
                  <span><strong>{b.batchNo}</strong> <span className="text-xs text-muted">exp {b.expiryDate ? formatDate(b.expiryDate) : "—"}</span></span>
                  <span className="num text-xs">{Number(availInUnit.toFixed(3))} left</span>
                  <Input aria-label={`Quantity from batch ${b.batchNo}`} type="number" inputMode="decimal" min="0" className={`h-8 w-20 ${Number(val) > availInUnit ? "border-warning" : ""}`} value={val} onChange={(e) => setAlloc(b.id, e.target.value)} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function QuickCustomer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: { id: string; name: string }) => void }) {
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [farm, setFarm] = useState(""); const [city, setCity] = useState("");
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog open={open} onClose={onClose} title="New customer">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Phone / WhatsApp"><Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></Field>
        <Field label="Farm / business"><Input value={farm} onChange={(e) => setFarm(e.target.value)} /></Field>
        <Field label="City" className="sm:col-span-2"><Input value={city} onChange={(e) => setCity(e.target.value)} /></Field>
      </div>
      {err && <p className="mt-2 text-sm text-danger" role="alert">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" type="button" onClick={onClose}><X className="size-4" />Cancel</Button>
        <Button type="button" disabled={pending || name.trim().length < 2} onClick={() => start(async () => {
          const r = await quickCustomerAction({ name, phone: phone || undefined, farmName: farm || undefined, city: city || undefined });
          if (r.ok) { onCreated(r.data); setName(""); setPhone(""); setFarm(""); setCity(""); setErr(null); } else setErr(r.error);
        })}>{pending && <Loader2 className="size-4 animate-spin" />}Create</Button>
      </div>
    </Dialog>
  );
}
