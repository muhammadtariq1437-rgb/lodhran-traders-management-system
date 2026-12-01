"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui";
import { Dialog } from "@/components/client/dialog";
import { useToast } from "@/components/client/toast";
import { saveVariantAction } from "./actions";

type Unit = { id: string; name: string };
type Conv = { unitId: string; factor: string; forPurchase: boolean; forSale: boolean };
export type VariantValues = { id?: string; name: string; sku?: string; barcode?: string; packagingSize?: string; baseUnitId: string; defaultPurchaseRate?: string; defaultSaleRate?: string; minimumSaleRate?: string; reorderLevel?: string; status: string; conversions: Conv[] };

export function VariantEditor({ productId, units, initial, label }: { productId: string; units: Unit[]; initial?: VariantValues; label: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<VariantValues>(initial ?? { name: "", baseUnitId: units[0]?.id ?? "", status: "active", conversions: [] });
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const set = (p: Partial<VariantValues>) => setV((x) => ({ ...x, ...p }));
  const baseName = units.find((u) => u.id === v.baseUnitId)?.name ?? "base unit";
  return (
    <>
      <Button type="button" size="sm" variant={initial ? "secondary" : "primary"} onClick={() => setOpen(true)}>{!initial && <Plus className="size-4" />}{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={initial ? `Edit variant ${initial.name}` : "Add packing"} wide>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Variant name" required hint="e.g. 1 L bottle, 500 g packet"><Input value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Code" hint="Leave blank to auto-generate"><Input value={v.sku ?? ""} onChange={(e) => set({ sku: e.target.value })} /></Field>
          <Field label="Barcode (optional)"><Input value={v.barcode ?? ""} onChange={(e) => set({ barcode: e.target.value })} /></Field>
          <Field label="Packaging size"><Input value={v.packagingSize ?? ""} onChange={(e) => set({ packagingSize: e.target.value })} placeholder="e.g. 1 L" /></Field>
          <Field label="Base (stock) unit" required hint="Stock and costs are tracked in this unit."><Select value={v.baseUnitId} onChange={(e) => set({ baseUnitId: e.target.value })}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
          <Field label="Status"><Select value={v.status} onChange={(e) => set({ status: e.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
          <Field label={`Default purchase rate per ${baseName}`}><Input type="number" min="0" step="0.01" value={v.defaultPurchaseRate ?? ""} onChange={(e) => set({ defaultPurchaseRate: e.target.value })} /></Field>
          <Field label={`Default sale rate per ${baseName}`} hint="Required before the medicine can be sold at a standard price."><Input type="number" min="0" step="0.01" value={v.defaultSaleRate ?? ""} onChange={(e) => set({ defaultSaleRate: e.target.value })} /></Field>
          <Field label={`Minimum sale rate per ${baseName}`}><Input type="number" min="0" step="0.01" value={v.minimumSaleRate ?? ""} onChange={(e) => set({ minimumSaleRate: e.target.value })} /></Field>
          <Field label={`Low stock alert at (${baseName})`}><Input type="number" min="0" step="1" value={v.reorderLevel ?? ""} onChange={(e) => set({ reorderLevel: e.target.value })} /></Field>
        </div>
        <div className="mt-4 rounded-lg border border-line">
          <div className="flex items-center justify-between border-b border-line bg-slate-50 px-3 py-2">
            <p className="text-xs font-semibold text-slate-600">Unit conversions (1 unit = factor × {baseName})</p>
            <Button type="button" size="sm" variant="secondary" onClick={() => set({ conversions: [...v.conversions, { unitId: units.find((u) => u.id !== v.baseUnitId && !v.conversions.some((c) => c.unitId === u.id))?.id ?? "", factor: "", forPurchase: true, forSale: true }] })}><Plus className="size-4" />Add</Button>
          </div>
          {v.conversions.length === 0 && <p className="px-3 py-2 text-xs text-muted">Only the base unit is used. Add e.g. “Carton = 12 bottles”.</p>}
          {v.conversions.map((c, i) => (
            <div key={i} className="grid grid-cols-[1fr_100px_auto_auto_auto] items-end gap-2 px-3 py-2">
              <Field label="Unit"><Select value={c.unitId} onChange={(e) => set({ conversions: v.conversions.map((x, j) => (j === i ? { ...x, unitId: e.target.value } : x)) })}>{units.filter((u) => u.id !== v.baseUnitId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
              <Field label={`× ${baseName}`}><Input type="number" min="0.0001" step="any" value={c.factor} onChange={(e) => set({ conversions: v.conversions.map((x, j) => (j === i ? { ...x, factor: e.target.value } : x)) })} /></Field>
              <label className="flex items-center gap-1 pb-2 text-xs"><input type="checkbox" checked={c.forPurchase} onChange={(e) => set({ conversions: v.conversions.map((x, j) => (j === i ? { ...x, forPurchase: e.target.checked } : x)) })} />Buy</label>
              <label className="flex items-center gap-1 pb-2 text-xs"><input type="checkbox" checked={c.forSale} onChange={(e) => set({ conversions: v.conversions.map((x, j) => (j === i ? { ...x, forSale: e.target.checked } : x)) })} />Sell</label>
              <Button type="button" variant="ghost" size="sm" aria-label="Remove conversion" onClick={() => set({ conversions: v.conversions.filter((_, j) => j !== i) })}><Trash2 className="size-4 text-danger" /></Button>
            </div>
          ))}
        </div>
        {err && <p className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" disabled={pending} onClick={() => start(async () => {
            const res = await saveVariantAction(productId, initial?.id ?? null, {
              ...v, sku: v.sku || null, barcode: v.barcode || null, packagingSize: v.packagingSize || null,
              defaultPurchaseRate: v.defaultPurchaseRate ?? "", defaultSaleRate: v.defaultSaleRate ?? "", minimumSaleRate: v.minimumSaleRate ?? "", reorderLevel: v.reorderLevel ?? "",
              conversions: v.conversions.map((c) => ({ ...c, factor: Number(c.factor) })),
            } as never);
            if (res.ok) { toast("success", "Variant saved."); setOpen(false); router.refresh(); } else { setErr(res.error); toast("error", res.error); }
          })}>{pending && <Loader2 className="size-4 animate-spin" />}Save variant</Button>
        </div>
      </Dialog>
    </>
  );
}
