"use client";
import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { adminLoginAction } from "../actions";

export function AdminLoginForm() {
  const [state, action, pending] = useActionState(adminLoginAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <Field label="Username" htmlFor="a-user"><Input id="a-user" name="username" autoComplete="username" required /></Field>
      <Field label="Password" htmlFor="a-pass"><Input id="a-pass" name="password" type="password" autoComplete="current-password" required /></Field>
      {state?.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <Button className="w-full" disabled={pending}>{pending && <Loader2 className="size-4 animate-spin" />}Sign in</Button>
    </form>
  );
}
