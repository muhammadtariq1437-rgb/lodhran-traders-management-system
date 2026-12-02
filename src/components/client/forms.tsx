"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/errors";
import { Button, Field, Textarea } from "@/components/ui";
import { useToast } from "./toast";
import { Dialog } from "./dialog";

/** Simple form → server action bridge with inline errors, toast, and optional redirect. */
export function ActionForm({ action, children, submitLabel = "Save", redirectTo, hardRedirectTo, onDone, className, resetOnSuccess, secondary }: {
  action: (fd: FormData) => Promise<ActionResult<{ id?: string } | unknown>>;
  children: ReactNode; submitLabel?: string; redirectTo?: string | ((data: unknown) => string); onDone?: (data: unknown) => void; className?: string; resetOnSuccess?: boolean; secondary?: ReactNode;
  /** Full page load after success (used when the whole page frame must change, e.g. after the first password change). */
  hardRedirectTo?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const toast = useToast();
  const router = useRouter();
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        start(async () => {
          const res = await action(fd);
          if (res.ok) {
            setError(null); setFieldErrors({});
            toast("success", res.message ?? "Saved.");
            if (resetOnSuccess) form.reset();
            onDone?.(res.data);
            if (hardRedirectTo) setTimeout(() => window.location.assign(hardRedirectTo), 600);
            else if (redirectTo) router.push(typeof redirectTo === "function" ? redirectTo(res.data) : redirectTo);
            else router.refresh();
          } else {
            setError(res.error); setFieldErrors(res.fieldErrors ?? {});
            toast("error", res.error);
          }
        });
      }}
    >
      <FieldErrorsContext errors={fieldErrors} />
      {children}
      {error && <p className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{error}</p>}
      <div className="mt-4 flex items-center justify-end gap-2">
        {secondary}
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="size-4 animate-spin" />}{submitLabel}</Button>
      </div>
    </form>
  );
}

function FieldErrorsContext({ errors }: { errors: Record<string, string[]> }) {
  const keys = Object.keys(errors);
  if (!keys.length) return null;
  return (
    <ul className="mb-3 list-inside list-disc rounded-lg border border-red-200 bg-danger-bg px-3 py-2 text-xs text-red-900" role="alert">
      {keys.map((k) => <li key={k}><strong>{k}</strong>: {errors[k][0]}</li>)}
    </ul>
  );
}

/** Button that opens a dialog requiring a reason, optionally showing an impact preview, then calls the action. */
export function ReasonAction({ label, title, description, impact, action, variant = "danger", confirmLabel = "Confirm", redirectTo, size = "sm" }: {
  label: ReactNode; title: string; description?: ReactNode; impact?: ReactNode; action: (reason: string) => Promise<ActionResult<unknown>>;
  variant?: "danger" | "secondary" | "primary"; confirmLabel?: string; redirectTo?: string; size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <Button type="button" variant={variant === "danger" ? "secondary" : variant} size={size} onClick={() => setOpen(true)} className={variant === "danger" ? "text-danger" : ""}>{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        {description && <div className="mb-3 text-sm text-slate-600">{description}</div>}
        {impact && <div className="mb-3">{impact}</div>}
        <Field label="Reason" required htmlFor="reason-input">
          <Textarea id="reason-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why (kept permanently in the audit log)" />
        </Field>
        {err && <p className="mt-2 rounded-lg bg-danger-bg px-3 py-2 text-sm text-red-900" role="alert">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" variant={variant === "danger" ? "danger" : "primary"} disabled={pending || reason.trim().length < 3}
            onClick={() => start(async () => {
              const res = await action(reason);
              if (res.ok) { toast("success", res.message ?? "Done."); setOpen(false); if (redirectTo) router.push(redirectTo); else router.refresh(); }
              else { setErr(res.error); toast("error", res.error); }
            })}>
            {pending && <Loader2 className="size-4 animate-spin" />}{confirmLabel}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

/** Button that calls an action without a reason, with a confirm step. */
export function ConfirmButton({ label, confirmText, action, variant = "secondary", size = "sm" }: { label: ReactNode; confirmText: string; action: () => Promise<ActionResult<unknown>>; variant?: "secondary" | "danger" | "primary"; size?: "sm" | "md" }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Please confirm">
        <p className="text-sm text-slate-700">{confirmText}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" variant={variant === "danger" ? "danger" : "primary"} disabled={pending} onClick={() => start(async () => {
            const res = await action();
            if (res.ok) { toast("success", res.message ?? "Done."); setOpen(false); router.refresh(); } else toast("error", res.error);
          })}>{pending && <Loader2 className="size-4 animate-spin" />}Confirm</Button>
        </div>
      </Dialog>
    </>
  );
}
