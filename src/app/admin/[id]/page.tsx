import { notFound } from "next/navigation";
import { requirePlatformAdmin, getBusiness } from "@/server/saas/platform";
import { accessFor } from "@/lib/access";
import { addMonths, formatDate, todayPK } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Alert, Badge, Card, DL, Field, Input, PageHeader, Select, Table, Textarea } from "@/components/ui";
import { ActionForm, ConfirmButton, ReasonAction } from "@/components/client/forms";
import { recordPaymentAction, resetOwnerPasswordAction, setStatusAction, updateSubscriptionAction } from "../actions";
import { ResetPassword } from "./reset";
const METHOD: Record<string, string> = { jazzcash: "JazzCash", easypaisa: "Easypaisa", bank: "Bank transfer", cash: "Cash" };

export const metadata = { title: "Business" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params; if (!isUuid(id)) notFound();
  const b = await getBusiness(id).catch(() => null); if (!b) notFound();
  const today = todayPK();
  const access = accessFor(b.status ? { status: b.status, paidUntil: b.paid_until, graceDays: b.grace_days ?? 7 } : null, today);
  const nextUntil = addMonths(b.paid_until && b.paid_until > today ? b.paid_until : today, b.billing === "yearly" || b.billing === "one_time" ? 12 : 1);
  return (
    <div className="space-y-4">
      <PageHeader title={b.name} crumbs={[{ href: "/admin", label: "Businesses" }, { label: b.name }]}
        description={<>Owner login <span className="font-mono">{b.owner}</span> · {b.users} user(s) · {b.bills} bill(s) · created {formatDate(b.created_at.slice(0, 10))}</>}
        actions={b.status === "suspended"
          ? <ConfirmButton label="Make active again" confirmText="Give this business full access again?" action={setStatusAction.bind(null, id, "active", "")} variant="primary" />
          : <ReasonAction label="Pause (read-only)" title={`Pause ${b.name}`} description="The shop can still see and download everything, but cannot add or change entries." action={setStatusAction.bind(null, id, "suspended")} confirmLabel="Pause account" />} />
      {access.message && <Alert tone={access.mode === "readonly" ? "danger" : "warning"}>{access.message}</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Record a payment">
          <ActionForm action={recordPaymentAction.bind(null, id)} submitLabel="Record payment" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount received (Rs)" required><Input name="amount" type="number" min="1" step="1" defaultValue={b.price && Number(b.price) > 0 ? Number(b.price) : undefined} required /></Field>
              <Field label="Date received" required><Input name="paidOn" type="date" defaultValue={today} required /></Field>
              <Field label="Method"><Select name="method" defaultValue="jazzcash"><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option><option value="bank">Bank transfer</option><option value="cash">Cash</option></Select></Field>
              <Field label="Transaction ID / reference"><Input name="reference" /></Field>
              <Field label="This payment covers until" required hint="The shop stays fully usable until this date."><Input name="coversUntil" type="date" defaultValue={nextUntil} required /></Field>
              <Field label="Note"><Input name="note" /></Field>
            </div>
          </ActionForm>
        </Card>
        <Card title="Subscription">
          <DL items={[["Status", access.mode === "readonly" ? <Badge tone="danger">read-only</Badge> : access.mode === "warn" ? <Badge tone="warning">pay soon</Badge> : <Badge tone="success">active</Badge>], ["Paid until", b.paid_until ? formatDate(b.paid_until) : "No end date"]]} />
          <ActionForm key={`${b.plan}|${b.billing}|${b.price}|${b.paid_until}|${b.grace_days}|${b.status}`} action={updateSubscriptionAction.bind(null, id)} submitLabel="Save subscription" className="mt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Plan"><Select name="plan" defaultValue={b.plan ?? "basic"}><option value="trial">Free trial</option><option value="basic">Basic</option><option value="business">Business</option><option value="lifetime">One-time</option><option value="founder">Founder (free)</option></Select></Field>
              <Field label="Billing"><Select name="billing" defaultValue={b.billing ?? "monthly"}><option value="monthly">Monthly</option><option value="yearly">Yearly</option><option value="one_time">One-time + yearly hosting</option><option value="free">Free</option></Select></Field>
              <Field label="Price (Rs)"><Input name="price" type="number" min="0" step="1" defaultValue={Number(b.price ?? 0)} /></Field>
              <Field label="Paid until" hint="Empty = never ends"><Input name="paidUntil" type="date" defaultValue={b.paid_until ?? ""} /></Field>
              <Field label="Grace days after paid-until"><Input name="graceDays" type="number" min="0" max="60" defaultValue={b.grace_days ?? 7} /></Field>
              <Field label="Contact phone"><Input name="contactPhone" defaultValue={b.phone ?? ""} /></Field>
            </div>
            <Field label="Notes" className="mt-3"><Textarea name="notes" /></Field>
          </ActionForm>
        </Card>
      </div>
      <Card title="Payments received" padded={false}>
        {b.payments.length === 0 ? <p className="p-4 text-sm text-muted">No payments recorded yet.</p> : (
          <Table><thead><tr><th className="th">Date</th><th className="th text-right">Amount</th><th className="th">Method</th><th className="th">Reference</th><th className="th">Covers until</th><th className="th">By</th></tr></thead>
            <tbody>{b.payments.map((p) => <tr key={p.id} className="tr"><td className="td">{formatDate(p.paidOn)}</td><td className="td num text-right">{formatMoney(p.amount)}</td><td className="td">{METHOD[p.method] ?? p.method}</td><td className="td">{p.reference ?? ""}</td><td className="td">{p.coversUntil ? formatDate(p.coversUntil) : ""}</td><td className="td text-xs">{p.recordedBy}</td></tr>)}</tbody></Table>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Users" actions={<ResetPassword action={resetOwnerPasswordAction.bind(null, id)} />} padded={false}>
          <Table><thead><tr><th className="th">Name</th><th className="th">Username</th><th className="th">Role</th><th className="th">Last login</th></tr></thead>
            <tbody>{b.userList.map((u) => <tr key={u.id} className="tr"><td className="td">{u.name}{!u.active && <Badge className="ml-1">inactive</Badge>}</td><td className="td font-mono text-xs">{u.username}</td><td className="td">{u.role}</td><td className="td text-xs">{u.last_login_at ? formatDate(u.last_login_at.slice(0, 10)) : "never"}</td></tr>)}</tbody></Table>
        </Card>
        <Card title="Admin history" padded={false}>
          {b.history.length === 0 ? <p className="p-4 text-sm text-muted">Nothing yet.</p> : (
            <ul className="divide-y divide-line text-sm">{b.history.map((h, i) => <li key={i} className="px-4 py-2"><span className="font-semibold">{h.action.replace("platform_", "").replace(/_/g, " ")}</span>{h.reason ? ` — ${h.reason}` : ""}<div className="text-xs text-muted">{formatDate(h.created_at.slice(0, 10))} · {h.reference}</div></li>)}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}
