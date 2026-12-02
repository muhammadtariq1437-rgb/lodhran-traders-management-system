"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import { formatMoney } from "@/lib/money";
import type { ActionResult } from "@/lib/errors";

export type ReturnRow = { id: string; label: string; batch: string; max: number; unit: string; unitValue: number; note?: string };

export function ReturnForm({ kind, docId, rows, accounts, today, minDate, action, redirectBase }: {
  kind: "sale" | "purchase"; docId: string; rows: ReturnRow[]; accounts: { value: string; label: string }[]; today: string; minDate: string;
  action: (input: never) => Promise<ActionResult<{ id: string; number: string }>>; redirectBase: string;
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [disp, setDisp] = useState<Record<string, string>>({});
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [settlement, setSettlement] = useState(kind === "sale" ? "adjust_balance" : "adjust_payable");
  const [acc, setAcc] = useState(accounts[0]?.value ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const estimate = rows.reduce((a, r) => a + (Number(qty[r.id]) || 0) * r.unitValue, 0);
  const over = rows.some((r) => (Number(qty[r.id]) || 0) > r.max);
  return (
    <div className="space-y-4">
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead><tr><th className="th">Medicine</th><th className="th">Batch</th><th className="th text-right">Returnable</th><th className="th">Return qty</th>{kind === "sale" && <th className="th">Condition</th>}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="td">{r.label}{r.note && <p className="text-xs text-warning">{r.note}</p>}</td><td className="td">{r.batch}</td>
              <td className="td num text-right">{r.max} {r.unit}</td>
              <td className="td"><Input aria-label={`Return quantity for ${r.label}`} type="number" min="0" max={r.max} step="any" className={`h-8 w-24 ${(Number(qty[r.id]) || 0) > r.max ? "border-danger" : ""}`} value={qty[r.id] ?? ""} disabled={r.max <= 0} onChange={(e) => setQty({ ...qty, [r.id]: e.target.value })} /></td>
              {kind === "sale" && <td className="td"><Select aria-label="Condition" className="h-8 w-40" value={disp[r.id] ?? "sellable"} onChange={(e) => setDisp({ ...disp, [r.id]: e.target.value })}><option value="sellable">Sellable (back to batch)</option><option value="quarantined">Put on hold</option><option value="expired">Expired</option><option value="damaged">Damaged (write off)</option></Select></td>}
            </tr>))}</tbody>
        </table>
      </div>
      <div className="card grid gap-3 p-4 md:grid-cols-3">
        <Field label="Return date" required><Input type="date" value={date} min={minDate} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="How it was settled">
          <Select value={settlement} onChange={(e) => setSettlement(e.target.value)}>
            {kind === "sale" ? <><option value="adjust_balance">Reduce customer balance</option><option value="refund">Refund cash/bank now</option></> : <><option value="adjust_payable">Reduce supplier payable</option><option value="refund">Supplier refunds cash/bank now</option></>}
          </Select>
        </Field>
        {settlement === "refund" && <Field label={kind === "sale" ? "Refund from account" : "Refund into account"}><Select value={acc} onChange={(e) => setAcc(e.target.value)}>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>}
        <Field label="Reason" required className="md:col-span-3"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <p className="text-sm md:col-span-2">Estimated credit at original {kind === "sale" ? "prices (incl. discount & tax share)" : "billed cost"}: <strong className="num">{formatMoney(estimate)}</strong></p>
        {err && <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900 md:col-span-3" role="alert">{err}</p>}
        <div className="flex justify-end md:col-span-3">
          <Button disabled={pending || over || reason.trim().length < 3 || estimate <= 0 && !rows.some((r) => Number(qty[r.id]) > 0)} onClick={() => start(async () => {
            const lines = rows.filter((r) => Number(qty[r.id]) > 0).map((r) => kind === "sale" ? { allocationId: r.id, quantity: Number(qty[r.id]), disposition: disp[r.id] ?? "sellable" } : { purchaseLineId: r.id, quantity: Number(qty[r.id]) });
            const input = kind === "sale" ? { saleId: docId, date, reason, settlement, refundAccountId: settlement === "refund" ? acc : null, lines } : { purchaseId: docId, date, reason, settlement, refundAccountId: settlement === "refund" ? acc : null, lines };
            const res = await action(input as never);
            if (res.ok) { toast("success", `${res.data.number} saved.`); router.push(`${redirectBase}/${res.data.id}`); } else { setErr(res.error); toast("error", res.error); }
          })}>{pending && <Loader2 className="size-4 animate-spin" />}Save return</Button>
        </div>
      </div>
    </div>
  );
}
