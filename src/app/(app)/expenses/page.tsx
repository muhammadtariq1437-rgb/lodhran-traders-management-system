import Link from "next/link";
import { sql } from "drizzle-orm";
import { Wallet } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging, likePattern, isUuid } from "@/lib/paging";
import { ButtonLink, Card, EmptyState, Money, PageHeader, Pagination, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { RankBars } from "@/components/client/charts";

export const metadata = { title: "Expenses" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("expenses.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const { page, limit, offset } = paging(sp);
  const q = sp.q?.trim() ?? "";
  const where = sql`e.organization_id=${s.organizationId} and e.date between ${p.from} and ${p.to}
    ${q ? sql`and (e.number ilike ${likePattern(q)} or e.description ilike ${likePattern(q)} or coalesce(e.payee,'') ilike ${likePattern(q)})` : sql``}
    ${isUuid(sp.category) ? sql`and e.category_id=${sp.category}` : sql``} ${["posted", "voided", "corrected"].includes(sp.status ?? "") ? sql`and e.status=${sp.status}` : sql``}`;
  const rows = await db.execute<{ id: string; number: string; date: string; category: string; description: string; payee: string | null; amount: string; account: string; status: string; purchase_id: string | null }>(sql`
    select e.id, e.number, e.date, c.name category, e.description, e.payee, e.amount, m.name account, e.status, e.purchase_id from expenses e join expense_categories c on c.id=e.category_id join money_accounts m on m.id=e.money_account_id
    where ${where} order by e.date desc, e.number desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; total: string }>(sql`select count(*)::int n, coalesce(sum(case when e.status='posted' then e.amount end),0) total from expenses e where ${where}`);
  const byCat = await db.execute<{ name: string; total: string }>(sql`select c.name, sum(e.amount) total from expenses e join expense_categories c on c.id=e.category_id where ${where} and e.status='posted' group by c.name order by 2 desc`);
  const monthly = await db.execute<{ month: string; total: string }>(sql`select to_char(e.date,'YYYY-MM') as month, sum(e.amount) total from expenses e where ${where} and e.status='posted' group by 1 order by 1`);
  const cats = await db.execute<{ id: string; name: string }>(sql`select id, name from expense_categories where organization_id=${s.organizationId} order by name`);
  return (
    <div className="space-y-4">
      <PageHeader title="Expenses" crumbs={[{ label: "Finance" }, { label: "Expenses" }]} description={`Total ${tot.n} · posted amount reduces net profit`} actions={s.permissions.has("expenses.manage") && <ButtonLink href="/expenses/new"><Wallet className="size-4" />Record expense</ButtonLink>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="card overflow-hidden">
          <FilterBar period placeholder="Number, description, payee…" exportHref="/api/export/expenses" pdfHref="/api/pdf/report/expenses"
            selects={[{ name: "category", label: "Category", options: cats.map((c) => ({ value: c.id, label: c.name })) }, { name: "status", label: "Status", options: [{ value: "posted", label: "Posted" }, { value: "voided", label: "Voided" }, { value: "corrected", label: "Corrected" }] }]} />
          <div className="border-b border-line bg-slate-50/60 px-4 py-2 text-sm">Posted total <Money value={tot.total} className="font-semibold" /></div>
          {rows.length === 0 ? <EmptyState icon={<Wallet className="size-5" />} title="No expenses in this period" /> : (
            <Table>
              <thead><tr><th className="th">Number</th><th className="th">Date</th><th className="th">Category</th><th className="th">Description</th><th className="th">Paid from</th><th className="th text-right">Amount</th><th className="th">Status</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.id} className="hover:bg-slate-50"><td className="td"><Link className="link" href={`/expenses/${r.id}`}>{r.number}</Link></td><td className="td num">{formatDate(r.date)}</td><td className="td">{r.category}</td><td className="td max-w-xs truncate">{r.description}{r.payee ? <span className="text-muted"> · {r.payee}</span> : null}</td><td className="td">{r.account}</td><td className="td text-right"><Money value={r.amount} /></td><td className="td"><StatusBadge status={r.status} /></td></tr>)}</tbody>
            </Table>
          )}
          <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
        </div>
        <div className="space-y-4">
          <Card title="By category"><RankBars items={byCat.map((c) => ({ label: c.name, value: Number(c.total) }))} /></Card>
          <Card title="Monthly breakdown" padded={false}>{monthly.length === 0 ? <p className="p-4 text-sm text-muted">—</p> : <Table><tbody>{monthly.map((m) => <tr key={m.month}><td className="td">{m.month}</td><td className="td text-right"><Money value={m.total} /></td></tr>)}</tbody></Table>}</Card>
        </div>
      </div>
    </div>
  );
}
