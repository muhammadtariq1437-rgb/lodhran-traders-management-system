"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, Loader2 } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import { createUserAction, resetPasswordAction } from "../actions";

function Reveal({ pw }: { pw: string }) {
  const toast = useToast();
  return (
    <div className="mt-2 rounded-lg border border-amber-200 bg-warning-bg p-3 text-sm text-amber-950" role="status">
      <p className="font-semibold">Temporary password (shown once):</p>
      <div className="mt-1 flex items-center gap-2"><code className="rounded bg-white px-2 py-1 font-mono">{pw}</code>
        <Button size="sm" variant="secondary" type="button" onClick={() => { navigator.clipboard?.writeText(pw); toast("info", "Copied."); }}><Copy className="size-3.5" />Copy</Button></div>
      <p className="mt-1 text-xs">Share it privately. The user must change it after signing in.</p>
    </div>
  );
}

export function TempPasswordButton({ userId }: { userId: string }) {
  const [pw, setPw] = useState<string | null>(null); const [pending, start] = useTransition(); const toast = useToast();
  return <div><Button size="sm" variant="secondary" type="button" disabled={pending} onClick={() => { if (!confirm("Generate a new temporary password and sign this user out?")) return; start(async () => { const r = await resetPasswordAction(userId); if (r.ok) setPw(r.data.tempPassword); else toast("error", r.error); }); }}>{pending ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}Reset password</Button>{pw && <Reveal pw={pw} />}</div>;
}

export function NewUserForm({ roles }: { roles: { id: string; name: string }[] }) {
  const [pw, setPw] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const form = e.currentTarget; start(async () => { const r = await createUserAction(fd); if (r.ok) { setPw(r.data.tempPassword); setErr(null); form.reset(); router.refresh(); } else setErr(r.error); }); }}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Full name" required><Input name="name" required /></Field>
        <Field label="Username" required><Input name="username" required pattern="[A-Za-z0-9._\-]+" /></Field>
        <Field label="Email"><Input name="email" type="email" /></Field>
        <Field label="Role"><Select name="roleId" defaultValue={roles.find((r) => /^sales/i.test(r.name))?.id ?? roles[roles.length - 1]?.id}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
      </div>
      {err && <p className="mt-2 text-sm text-danger" role="alert">{err}</p>}
      <div className="mt-3 flex justify-end"><Button disabled={pending}>{pending && <Loader2 className="size-4 animate-spin" />}Create user</Button></div>
      {pw && <Reveal pw={pw} />}
    </form>
  );
}
