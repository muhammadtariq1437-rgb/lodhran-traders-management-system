"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Combobox } from "@/components/client/combobox";
import { useToast } from "@/components/client/toast";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { searchVariants, variantDetail } from "../../../lookup-actions";
import { adjustmentAction } from "../../actions";

type Detail = NonNullable<Awaited<ReturnType<typeof variantDetail>>>;
const TYPES = [
  { v: "decrease", l: "Decrease (count correction)" }, { v: "increase", l: "Increase (count correction / found stock)" }, { v: "damage", l: "Damage / breakage write-off" },
  { v: "expiry", l: "Expired write-off" }, { v: "quarantine", l: "Quarantine batch (block sale)" }, { v: "release", l: "Release from quarantine" }, { v: "disposal", l: "Dispose (destroy)" },
];

export function AdjustForm({ today, reasons, preset, seeCost }: { today: string; reasons: string[]; preset?: { variantId: string; label: string; batchId: string; type?: string }; seeCost: boolean }) {
  const [variantId, setVariantId] = useState<string | null>(preset?.variantId ?? null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [batchId, setBatchId] = useState(preset?.batchId ?? "");
  const [type, setType] = useState(preset?.type ?? "decrease");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState(reasons[0] ?? "");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  useEffect(() => { if (variantId) variantDetail(variantId, null).then(setDetail); else setDetail(null); }, [variantId]);
  const batch = detail?.batches.find((b) => b.id === batchId);
  const statusOnly = type === "quarantine" || type === "release";
  return (
    <div className="card grid gap-3 p-5 md:grid-cols-2">
      <Field label="Medicine" required className="md:col-span-2"><Combobox value={variantId} selectedLabel={preset?.label} search={(q) => searchVariants(q, "purchase")} onChange={(v) => { setVariantId(v); setBatchId(""); }} /></Field>
      <Field label="Batch" required>
        <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
          <option value="">Select batch…</option>
          {detail?.batches.map((b) => <option key={b.id} value={b.id}>{b.batchNo} · avail {Number(b.available)} · exp {b.expiryDate ? formatDate(b.expiryDate) : "—"} {b.status !== "active" ? `(${b.status})` : b.expired ? "(expired)" : ""}</option>)}
        </Select>
      </Field>
      <Field label="Adjustment type" required><Select value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</Select></Field>
      {!statusOnly && <Field label="Quantity (base unit)" required hint={batch ? `Available: ${Number(batch.available)}` : undefined}><Input type="number" min="0.001" step="any" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>}
      {type === "increase" && seeCost && batch && "unitCost" in batch && !batch.unitCost && <Field label="Unit cost (batch cost unknown)"><Input type="number" min="0" step="0.0001" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>}
      <Field label="Date" required><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Reason" required><Select value={reasons.includes(reason) ? reason : "__custom"} onChange={(e) => setReason(e.target.value === "__custom" ? "" : e.target.value)}>{reasons.map((r) => <option key={r} value={r}>{r}</option>)}<option value="__custom">Other (type below)</option></Select></Field>
      {!reasons.includes(reason) && <Field label="Reason detail" required className="md:col-span-2"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
      <Field label="Notes" className="md:col-span-2"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {err && <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900 md:col-span-2" role="alert">{err}</p>}
      <div className="flex justify-end md:col-span-2">
        <Button disabled={pending || !batchId || (!statusOnly && !(Number(qty) > 0)) || reason.trim().length < 3} onClick={() => start(async () => {
          const res = await adjustmentAction({ date, type: type as never, reason, notes: notes || undefined, lines: [{ batchId, quantity: statusOnly ? Number(batch?.available || 1) || 1 : Number(qty), unitCost: cost ? Number(cost) : undefined }] });
          if (res.ok) { toast("success", `${res.data.number} posted.`); router.push("/inventory/adjustments"); } else { setErr(res.error); toast("error", res.error); }
        })}>{pending && <Loader2 className="size-4 animate-spin" />}Post adjustment</Button>
      </div>
    </div>
  );
}
