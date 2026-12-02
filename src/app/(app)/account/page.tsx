import { requireUser } from "@/server/auth";
import { Alert, Card, Field, Input, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/client/forms";
import { changePasswordAction } from "../settings/actions";

export const metadata = { title: "My account" };
export default async function Page() {
  const s = await requireUser();
  return (
    <div className="max-w-lg">
      <PageHeader title="My account" description={`${s.name} · ${s.username} · ${s.roleName}`} />
      {s.mustChangePassword && <div className="mb-4"><Alert tone="warning" title="Change your temporary password">For security, choose your own password before continuing.</Alert></div>}
      <Card title="Change password">
        <ActionForm action={changePasswordAction} submitLabel="Change password" redirectTo={s.mustChangePassword ? undefined : "/"} hardRedirectTo={s.mustChangePassword ? "/" : undefined} resetOnSuccess>
          <div className="grid gap-3">
            <Field label="Current password" required><Input name="current" type="password" autoComplete="current-password" required /></Field>
            <Field label="New password" required hint="At least 10 characters with letters and numbers."><Input name="next" type="password" autoComplete="new-password" minLength={10} required /></Field>
            <Field label="Confirm new password" required><Input name="confirm" type="password" autoComplete="new-password" minLength={10} required /></Field>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
