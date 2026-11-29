"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { Dialog } from "@/components/client/dialog";
import { useToast } from "@/components/client/toast";
import { reconcileAction } from "../actions";

export function Reconcile({ id, needsBatch, batches, today }: { id: string; needsBatch: boolean; batches: { id: string; label: string }[]; today: string }) {
  const [open, setOpen] = useState(false); const [batch, setBatch] = useState(batches[0]?.id ?? ""); const [notes, setNotes] = useState(""); const [date, setDate] = useState(today);
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null);
  const toast = useToast(); const router = useRouter();
  return (<>
    <Button size="sm" onClick={() => setOpen(true)}>Reconcile</Button>
    <Dialog open={open} onClose={() => setOpen(false)} title="Reconcile stock exception">
      <p className="mb-3 text-sm text-muted">{needsBatch ? "Select the batch the goods were physically taken from. Its quantity is deducted now and COGS is posted at that batch's actual cost." : "The override was against a batch that went negative. Reconcile once that batch has been corrected by a purchase or count adjustment."}</p>
      {needsBatch && <Field label="Batch"><Select value={batch} onChange={(e) => setBatch(e.target.value)}>{batches.length === 0 && <option value="">No batches with stock</option>}{batches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></Field>}
      <Field label="Date" className="mt-2"><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Notes" required className="mt-2"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {err && <p className="mt-2 text-sm text-danger" role="alert">{err}</p>}
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button disabled={pending || notes.trim().length < 3 || (needsBatch && !batch)} onClick={() => start(async () => { const r = await reconcileAction(id, needsBatch ? batch : null, notes, date); if (r.ok) { toast("success", "Reconciled."); setOpen(false); router.refresh(); } else setErr(r.error); })}>{pending && <Loader2 className="size-4 animate-spin" />}Reconcile</Button></div>
    </Dialog>
  </>);
}
