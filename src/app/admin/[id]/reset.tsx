"use client";
import { useState, useTransition } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import type { ActionResult } from "@/lib/errors";

/** Owner forgot the password: make a new temporary one and show it once. */
export function ResetPassword({ action }: { action: () => Promise<ActionResult<{ username: string; tempPassword: string }>> }) {
  const [pending, start] = useTransition(); const toast = useToast();
  const [pw, setPw] = useState<{ username: string; tempPassword: string } | null>(null);
  return (
    <div className="flex items-center gap-2">
      {pw && <span className="rounded bg-amber-100 px-2 py-1 font-mono text-xs">{pw.username} / {pw.tempPassword}</span>}
      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => { if (!confirm("Make a new temporary password for the owner? The old one stops working.")) return; start(async () => { const r = await action(); if (r.ok) setPw(r.data); else toast("error", r.error); }); }}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}Reset owner password
      </Button>
    </div>
  );
}
