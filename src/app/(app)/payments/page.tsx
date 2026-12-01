import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import { sql } from "drizzle-orm";
import { Banknote, HandCoins } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { paging, likePattern } from "@/lib/paging";
import { Badge, ButtonLink, EmptyState, Money, PageHeader, Pagination, StatusBadge, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Money received & paid" };
const KIND: Record<string, string> = { receipt: "Payment received", supplier_payment: "Paid to supplier", customer_refund: "Refund to customer", supplier_refund: "Refund from supplier" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("payments.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const { page, limit, offset } = paging(sp);
  const q = sp.q?.trim() ?? "";
  const where = sql`p.organization_id=${s.organizationId} and p.date between ${p.from} and ${p.to}
    ${q ? sql`and (p.number ilike ${likePattern(q)} or coalesce(c.name, sp.name) ilike ${likePattern(q)} or coalesce(p.reference,'') ilike ${likePattern(q)})` : sql``}
    ${sp.kind && KIND[sp.kind] ? sql`and p.kind=${sp.kind}` : sql``} ${sp.method ? sql`and p.method=${sp.method}` : sql``}
    ${["posted", "voided"].includes(sp.status ?? "") ? sql`and p.status=${sp.status}` : sql``}`;
  const from = sql`from payments p left join customers c on c.id=p.party_id and p.party_type='customer' left join suppliers sp on sp.id=p.party_id and p.party_type='supplier' join money_accounts m on m.id=p.money_account_id`;
  const rows = await db.execute<{ id: string; number: string; date: string; kind: string; party: string; party_type: string; party_id: string; amount: string; method: string; account: string; reference: string | null; status: string; source_type: string | null }>(sql`
    select p.id, p.number, p.date, p.kind, coalesce(c.name, sp.name) party, p.party_type, p.party_id, p.amount, p.method, m.name account, p.reference, p.status, p.source_type ${from} where ${where} order by p.date desc, p.number desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; inflow: string; outflow: string }>(sql`select count(*)::int n,
    coalesce(sum(case when p.status='posted' and p.kind in ('receipt','supplier_refund') then p.amount end),0) inflow,
    coalesce(sum(case when p.status='posted' and p.kind in ('supplier_payment','customer_refund') then p.amount end),0) outflow ${from} where ${where}`);
  const methods = await db.execute<{ code: string; name: string }>(sql`select code, name from payment_methods where organization_id=${s.organizationId}`);
  return (
    <div>
      <PageHeader title="Money received & paid" crumbs={[{ label: "Finance" }, { label: "Money received & paid" }]}
        actions={<>{s.permissions.has("payments.receive") && <ButtonLink href="/payments/new?kind=receipt"><HandCoins className="size-4" />Receive</ButtonLink>}{s.permissions.has("payments.pay") && <ButtonLink variant="secondary" href="/payments/new?kind=supplier_payment"><Banknote className="size-4" />Pay supplier</ButtonLink>}</>} />
      <div className="card overflow-hidden">
        <FilterBar period placeholder="Number, party, reference…" exportHref="/api/export/payments"
          selects={[{ name: "kind", label: "Type", options: Object.entries(KIND).map(([value, label]) => ({ value, label })) }, { name: "method", label: "Method", options: methods.map((m) => ({ value: m.code, label: m.name })) }, { name: "status", label: "Status", options: [{ value: "posted", label: "Saved" }, { value: "voided", label: "Cancelled" }] }]} />
        <div className="flex flex-wrap gap-x-6 border-b border-line bg-slate-50/60 px-4 py-2 text-sm"><span>{tot.n} records</span><span>Money in <Money value={tot.inflow} className="font-semibold text-success" /></span><span>Money out <Money value={tot.outflow} className="font-semibold" /></span></div>
        {rows.length === 0 ? <EmptyState icon={<HandCoins className="size-5" />} title="No receipts or payments in this period" /> : (
          <Table>
            <thead><tr><th className="th">Number</th><th className="th">Date</th><th className="th">Type</th><th className="th">Customer / supplier</th><th className="th">Method</th><th className="th">Account</th><th className="th">Reference</th><th className="th text-right">Amount</th><th className="th">Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="td"><Link className="link" href={`/payments/${r.id}`}>{r.number}</Link>{r.source_type && <Badge className="ml-1.5">{say(r.source_type)}</Badge>}</td>
                <td className="td num">{formatDate(r.date)}</td><td className="td"><Badge tone={r.kind === "receipt" || r.kind === "supplier_refund" ? "success" : "neutral"}>{KIND[r.kind]}</Badge></td>
                <td className="td"><Link className="hover:text-primary" href={`/${r.party_type}s/${r.party_id}`}>{r.party}</Link></td>
                <td className="td capitalize">{say(r.method)}</td><td className="td">{r.account}</td><td className="td">{r.reference ?? ""}</td>
                <td className="td text-right"><Money value={r.amount} /></td><td className="td"><StatusBadge status={r.status} /></td>
              </tr>))}</tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
