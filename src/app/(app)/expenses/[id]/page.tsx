import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { Printer } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { financeLookups } from "@/server/queries/lookups";
import { formatDate, formatDateTime, todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import { Alert, Card, DL, Money, PageHeader, StatusBadge } from "@/components/ui";
import { ReasonAction } from "@/components/client/forms";
import { ExpenseForm } from "../expense-form";
import { correctExpenseAction, voidExpenseAction } from "../../payments/actions";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("expenses.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [e] = await db.execute<{ id: string; number: string; date: string; category_id: string; category: string; description: string; amount: string; money_account_id: string; account: string; method: string; payee: string | null; narration: string | null; notes: string | null; status: string; purchase_id: string | null; corrects_id: string | null; correction_reason: string | null; created_at: string; user: string | null }>(sql`
    select e.*, c.name category, m.name account, u.name "user" from expenses e join expense_categories c on c.id=e.category_id join money_accounts m on m.id=e.money_account_id left join users u on u.id=e.created_by where e.id=${id} and e.organization_id=${s.organizationId}`);
  if (!e) notFound();
  const canEdit = e.status === "posted" && !e.purchase_id && s.permissions.has("expenses.manage");
  const lookups = canEdit ? await financeLookups(s.organizationId) : null;
  return (
    <div className="space-y-4">
      <PageHeader title={`Expense ${e.number}`} crumbs={[{ href: "/expenses", label: "Expenses" }, { label: e.number }]} description={<span className="flex items-center gap-2"><StatusBadge status={e.status} />{formatDate(e.date)} · by {e.user ?? "system"} {formatDateTime(e.created_at)}</span>}
        actions={<><a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/expense/${id}?size=A5`} target="_blank" rel="noopener"><Printer className="size-4" />Voucher</a>
          {canEdit && <ReasonAction label="Void" title={`Void ${e.number}`} action={voidExpenseAction.bind(null, id)} confirmLabel="Void expense" description="Reverses the journal and restores the account balance." />}</>} />
      {e.status !== "posted" && <Alert tone="warning" title={`This expense is ${e.status}`}>{e.correction_reason}</Alert>}
      {e.purchase_id && <Alert tone="info">Freight expensed from <Link className="link" href={`/purchases/${e.purchase_id}`}>a purchase</Link>. Correct the purchase to change it.</Alert>}
      {e.corrects_id && <Alert tone="info">This expense corrects <Link className="link" href={`/expenses/${e.corrects_id}`}>an earlier entry</Link>.</Alert>}
      <Card title="Details"><DL items={[["Category", e.category], ["Description", e.description], ["Amount", <Money key="a" value={e.amount} />], ["Paid from", e.account], ["Method", e.method], ["Payee", e.payee], ["Narration", e.narration], ["Notes", e.notes]]} /></Card>
      {canEdit && lookups && (
        <details className="card p-4"><summary className="cursor-pointer text-sm font-semibold text-primary">Correct this expense</summary>
          <p className="my-2 text-sm text-muted">The original is reversed and kept; a corrected expense is posted in the same transaction.</p>
          <ExpenseForm action={correctExpenseAction.bind(null, id)} {...lookups} today={todayPK()} correction values={{ date: e.date, categoryId: e.category_id, description: e.description, amount: e.amount, moneyAccountId: e.money_account_id, method: e.method, payee: e.payee, narration: e.narration, notes: e.notes }} />
        </details>
      )}
    </div>
  );
}
