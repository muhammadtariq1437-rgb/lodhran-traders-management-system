import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { todayPK, formatDate } from "@/lib/dates";
import { D } from "@/lib/money";
import { Badge, Card, Field, Input, Money, PageHeader, Select, StatusBadge, Table } from "@/components/ui";
import { ActionForm } from "@/components/client/forms";
import { createAccountAction, equityAction, transferAction } from "../payments/actions";

export const metadata = { title: "Cash & bank" };

export default async function Page() {
  const s = await requireUser("accounts.view");
  const manage = s.permissions.has("accounts.manage");
  const rows = await db.execute<{ id: string; name: string; type: string; bank_name: string | null; masked_identifier: string | null; status: string; allow_negative: boolean; balance: string; is_default_cash: boolean }>(sql`
    select m.id, m.name, m.type, m.bank_name, m.masked_identifier, m.status, m.allow_negative, m.is_default_cash,
      coalesce((select sum(jl.debit-jl.credit) from journal_lines jl where jl.account_id=m.ledger_account_id),0) balance
    from money_accounts m where m.organization_id=${s.organizationId} order by m.is_default_cash desc, m.type, m.name`);
  const recent = await db.execute<{ kind: string; number: string; date: string; amount: string; detail: string }>(sql`
    (select 'Transfer' kind, t.number, t.date::text, t.amount, f.name || ' → ' || tt.name detail, t.created_at from transfers t join money_accounts f on f.id=t.from_account_id join money_accounts tt on tt.id=t.to_account_id where t.organization_id=${s.organizationId} order by t.created_at desc limit 8)
    union all (select initcap(replace(e.type,'_',' ')), e.number, e.date::text, e.amount, m.name || coalesce(' — ' || e.reason, ''), e.created_at from equity_transactions e join money_accounts m on m.id=e.money_account_id where e.organization_id=${s.organizationId} order by e.created_at desc limit 8)
    order by 3 desc limit 10`);
  const today = todayPK();
  const accOpts = rows.filter((r) => r.status === "active").map((r) => <option key={r.id} value={r.id}>{r.name}</option>);
  return (
    <div className="space-y-4">
      <PageHeader title="Cash & bank" crumbs={[{ label: "Finance" }, { label: "Cash & bank" }]} description="Balances update by themselves from your bills, payments and expenses." />
      <Card padded={false} title="Accounts">
        <Table>
          <thead><tr><th className="th">Account</th><th className="th">Type</th><th className="th">Bank / account no.</th><th className="th">Status</th><th className="th text-right">Balance</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.id} className="hover:bg-slate-50"><td className="td"><Link className="link" href={`/accounts/${r.id}`}>{r.name}</Link>{r.is_default_cash && <Badge className="ml-1.5">default cash</Badge>}{r.allow_negative && <Badge tone="warning" className="ml-1.5">can go below zero</Badge>}</td><td className="td capitalize">{say(r.type)}</td><td className="td">{[r.bank_name, r.masked_identifier].filter(Boolean).join(" · ") || "—"}</td><td className="td"><StatusBadge status={r.status} /></td><td className="td text-right font-semibold"><Money value={r.balance} colored /></td></tr>)}
            <tr className="font-bold"><td className="td" colSpan={4}>Total</td><td className="td text-right"><Money value={rows.reduce((a, r) => a.plus(r.balance), D(0)).toString()} /></td></tr>
          </tbody>
        </Table>
      </Card>
      {manage && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card title="Move money between accounts">
            <ActionForm action={transferAction} submitLabel="Record transfer" resetOnSuccess>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="From"><Select name="fromAccountId" required>{accOpts}</Select></Field>
                <Field label="To"><Select name="toAccountId" required>{accOpts}</Select></Field>
                <Field label="Amount (Rs)" required><Input name="amount" type="number" min="0.01" step="0.01" required /></Field>
                <Field label="Date"><Input name="date" type="date" defaultValue={today} max={today} required /></Field>
                <Field label="Reference" className="sm:col-span-2"><Input name="reference" /></Field>
              </div>
              <p className="mt-2 text-xs text-muted">Moving money between your own accounts is not income or expense.</p>
            </ActionForm>
          </Card>
          <Card title="Owner money in / out & cash corrections">
            <ActionForm action={equityAction} submitLabel="Record" resetOnSuccess>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Type"><Select name="type"><option value="capital">Owner put money in</option><option value="drawing">Owner took money out</option><option value="adjustment_in">Cash was extra (correction)</option><option value="adjustment_out">Cash was short (correction)</option></Select></Field>
                <Field label="Account"><Select name="moneyAccountId" required>{accOpts}</Select></Field>
                <Field label="Amount (Rs)" required><Input name="amount" type="number" min="0.01" step="0.01" required /></Field>
                <Field label="Date"><Input name="date" type="date" defaultValue={today} max={today} required /></Field>
                <Field label="Reason" className="sm:col-span-2" hint="Needed for cash corrections."><Input name="reason" /></Field>
              </div>
            </ActionForm>
          </Card>
          <Card title="New account">
            <ActionForm action={createAccountAction} submitLabel="Create account" resetOnSuccess>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name" required className="sm:col-span-2"><Input name="name" required /></Field>
                <Field label="Type"><Select name="type"><option value="cash">Cash</option><option value="petty_cash">Petty cash</option><option value="bank">Bank</option><option value="wallet">Mobile wallet</option></Select></Field>
                <Field label="Bank name"><Input name="bankName" /></Field>
                <Field label="Last 4 digits" hint="e.g. ****1234 (never the full number)"><Input name="maskedIdentifier" /></Field>
                <Field label="Old balance"><Input name="openingBalance" type="number" step="0.01" defaultValue="0" /></Field>
                <Field label="Start date"><Input name="openingDate" type="date" defaultValue={today} max={today} /></Field>
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allowNegative" />Allow balance below zero</label>
              </div>
            </ActionForm>
          </Card>
        </div>
      )}
      <Card title="Recent money moves" padded={false}>
        {recent.length === 0 ? <p className="p-4 text-sm text-muted">None yet.</p> : <Table><tbody>{recent.map((r) => <tr key={r.number}><td className="td">{r.number}</td><td className="td num">{formatDate(r.date)}</td><td className="td">{({ capital: "Owner put money in", drawing: "Owner took money out", adjustment_in: "Cash was extra", adjustment_out: "Cash was short", transfer: "Money moved" } as Record<string, string>)[r.kind.toLowerCase()] ?? say(r.kind)}</td><td className="td">{r.detail}</td><td className="td text-right"><Money value={r.amount} /></td></tr>)}</tbody></Table>}
      </Card>
    </div>
  );
}
