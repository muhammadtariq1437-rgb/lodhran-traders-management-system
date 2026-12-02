"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import { demoResetAction, startFreshAction } from "../actions";
export function DemoReset() {
  const [text, setText] = useState(""); const [pending, start] = useTransition(); const toast = useToast(); const router = useRouter();
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label='Type "RESET DEMO" to confirm'><Input value={text} onChange={(e) => setText(e.target.value)} className="w-56" /></Field>
      <Button variant="danger" disabled={pending || text !== "RESET DEMO"} onClick={() => start(async () => { const r = await demoResetAction(text); if (r.ok) { toast("success", r.message ?? "Reset."); setText(""); router.push("/"); router.refresh(); } else toast("error", r.error); })}>{pending ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}Reset demo data</Button>
    </div>
  );
}

export function StartFresh() {
  const [text, setText] = useState(""); const [pending, start] = useTransition(); const toast = useToast(); const router = useRouter();
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field htmlFor="sf-confirm" label='Type "START FRESH" to confirm'><Input id="sf-confirm" value={text} onChange={(e) => setText(e.target.value)} className="w-56" /></Field>
      <Button variant="danger" disabled={pending || text !== "START FRESH"} onClick={() => start(async () => { const r = await startFreshAction(text); if (r.ok) { toast("success", r.message ?? "Done."); setText(""); router.push("/"); router.refresh(); } else toast("error", r.error); })}>{pending ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}Remove demo data &amp; start fresh</Button>
    </div>
  );
}
