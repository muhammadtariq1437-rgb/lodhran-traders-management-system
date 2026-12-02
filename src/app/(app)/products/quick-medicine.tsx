"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Tag } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui";
import { Dialog } from "@/components/client/dialog";
import { useToast } from "@/components/client/toast";
import { quickMedicineAction } from "./actions";

type Unit = { id: string; name: string; code: string };
export type QuickPreset = { productId: string; name: string; unitId?: string; packing?: string; saleRate?: string; purchaseRate?: string };

/** One simple form: name, how it is sold, rates and (optionally) how many are in the shop right now. */
export function QuickMedicine({ units, preset, label, variant = "primary", size = "md", canStock, startOpen = false }: {
  units: Unit[]; preset?: QuickPreset; label: string; variant?: "primary" | "secondary" | "accent"; size?: "sm" | "md" | "lg"; canStock: boolean; startOpen?: boolean;
}) {
  const sold = units.filter((u) => ["bottle", "can", "packet", "box", "piece", "carton"].includes(u.code));
  const [open, setOpen] = useState(startOpen);
  const [name, setName] = useState(preset?.name ?? "");
  const [unitId, setUnitId] = useState(preset?.unitId ?? sold[0]?.id ?? units[0]?.id ?? "");
  const [packing, setPacking] = useState(preset?.packing ?? "");
  const [saleRate, setSaleRate] = useState(preset?.saleRate ?? "");
  const [purchaseRate, setPurchaseRate] = useState(preset?.purchaseRate ?? "");
  const [qty, setQty] = useState("");
  const [batch, setBatch] = useState("");
  const [expiry, setExpiry] = useState("");
  const [stockDate, setStockDate] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const unitName = units.find((u) => u.id === unitId)?.name.toLowerCase() ?? "unit";

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>{preset ? <Tag className="size-4" /> : <Plus className="size-4" />}{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={preset ? `Rate for ${preset.name}` : "Add a medicine"}>
        <div className="grid gap-3">
          {!preset && <Field htmlFor="qm-name" label="Medicine name" required><Input id="qm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. ZOREX" autoFocus /></Field>}
          <div className="grid grid-cols-2 gap-3">
            <Field htmlFor="qm-unit" label="Sold as" required><Select id="qm-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={!!preset?.unitId}>{(sold.length ? sold : units).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
            <Field htmlFor="qm-pack" label="Packing (optional)" hint="e.g. 1 litre, 500 ml, 100 g"><Input id="qm-pack" value={packing} onChange={(e) => setPacking(e.target.value)} disabled={!!preset?.packing} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field htmlFor="qm-sale" label={`Sale rate (Rs per ${unitName})`} required><Input id="qm-sale" type="number" inputMode="decimal" min="0" step="0.01" value={saleRate} onChange={(e) => setSaleRate(e.target.value)} className="h-11 text-lg font-semibold" /></Field>
            <Field htmlFor="qm-buy" label={`Purchase rate (Rs per ${unitName})`} hint="What you pay the supplier"><Input id="qm-buy" type="number" inputMode="decimal" min="0" step="0.01" value={purchaseRate} onChange={(e) => setPurchaseRate(e.target.value)} className="h-11 text-lg" /></Field>
          </div>
          {canStock && !preset?.packing && (
            <div className="rounded-lg border border-dashed border-line p-3">
              <p className="mb-2 text-sm font-semibold">Stock in the shop right now (optional)</p>
              <div className="grid grid-cols-3 gap-2">
                <Field htmlFor="qm-qty" label={`How many ${unitName}s`}><Input id="qm-qty" type="number" inputMode="numeric" min="0" step="1" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
                <Field htmlFor="qm-batch" label="Batch no."><Input id="qm-batch" value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="auto" /></Field>
                <Field htmlFor="qm-exp" label="Expiry"><Input id="qm-exp" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
              </div>
              <div className="mt-2 w-48"><Field htmlFor="qm-sdate" label="Stock date" hint="Leave empty for today"><Input id="qm-sdate" type="date" value={stockDate} onChange={(e) => setStockDate(e.target.value)} /></Field></div>
              <p className="mt-1 text-xs text-muted">Later stock is added with “Add stock (purchase)”.</p>
            </div>
          )}
          {err && <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" size="lg" disabled={pending || !(Number(saleRate) > 0) || (!preset && name.trim().length < 2)} onClick={() => start(async () => {
              const r = await quickMedicineAction({ productId: preset?.productId ?? null, name: preset ? undefined : name, unitId, packing: packing || null, saleRate: Number(saleRate), purchaseRate: purchaseRate === "" ? null : Number(purchaseRate), stockQty: qty === "" ? null : Number(qty), batchNo: batch || null, expiryDate: expiry || null, stockDate: stockDate || null } as never);
              if (r.ok) { toast("success", r.message ?? "Saved."); setOpen(false); if (!preset) { setName(""); setPacking(""); setSaleRate(""); setPurchaseRate(""); } setQty(""); setBatch(""); setExpiry(""); setStockDate(""); router.refresh(); }
              else { setErr(r.error); toast("error", r.error); }
            })}>{pending && <Loader2 className="size-4 animate-spin" />}Save</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
