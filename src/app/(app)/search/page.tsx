import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { likePattern } from "@/lib/paging";
import { formatDate } from "@/lib/dates";
import { Card, EmptyState, Money, PageHeader } from "@/components/ui";

export const metadata = { title: "Search" };
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const s = await requireUser();
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const has = (p: Parameters<typeof s.permissions.has>[0]) => s.permissions.has(p);
  const L = likePattern(q);
  const [customers, suppliers, products, sales, purchases, payments] = q.length < 2 ? [[], [], [], [], [], []] : await Promise.all([
    has("customers.view") ? db.execute<{ id: string; name: string; code: string; phone: string | null }>(sql`select id, name, code, phone from customers where organization_id=${s.organizationId} and (name ilike ${L} or code ilike ${L} or coalesce(phone,'') ilike ${L}) limit 8`) : [],
    has("suppliers.view") ? db.execute<{ id: string; name: string; code: string; phone: string | null }>(sql`select id, name, code, phone from suppliers where organization_id=${s.organizationId} and (name ilike ${L} or code ilike ${L} or coalesce(phone,'') ilike ${L}) limit 8`) : [],
    has("products.view") ? db.execute<{ id: string; name: string; code: string }>(sql`select distinct p.id, p.name, p.code from products p left join product_variants v on v.product_id=p.id where p.organization_id=${s.organizationId} and (p.name ilike ${L} or p.code ilike ${L} or coalesce(v.sku,'') ilike ${L} or coalesce(v.barcode,'')=${q}) limit 8`) : [],
    has("sales.view") ? db.execute<{ id: string; number: string; date: string; total: string; party: string }>(sql`select s.id, s.number, s.date, s.total, c.name party from sales s join customers c on c.id=s.customer_id where s.organization_id=${s.organizationId} and s.number ilike ${L} order by s.date desc limit 8`) : [],
    has("purchases.view") ? db.execute<{ id: string; number: string; date: string; total: string; party: string }>(sql`select p.id, p.number, p.date, p.total, sp.name party from purchases p join suppliers sp on sp.id=p.supplier_id where p.organization_id=${s.organizationId} and (p.number ilike ${L} or coalesce(p.supplier_invoice_no,'') ilike ${L}) order by p.date desc limit 8`) : [],
    has("payments.view") ? db.execute<{ id: string; number: string; date: string; total: string; party: string }>(sql`select p.id, p.number, p.date, p.amount total, coalesce(p.reference,'') party from payments p where p.organization_id=${s.organizationId} and (p.number ilike ${L} or coalesce(p.reference,'') ilike ${L}) order by p.date desc limit 8`) : [],
  ]);
  const showCost = has("costs.view");
  const groups: [string, { href: string; title: string; sub: string; amount?: string }[]][] = [
    ["Customers", customers.map((r) => ({ href: `/customers/${r.id}`, title: r.name, sub: [r.code, r.phone].filter(Boolean).join(" · ") }))],
    ["Suppliers", suppliers.map((r) => ({ href: `/suppliers/${r.id}`, title: r.name, sub: [r.code, r.phone].filter(Boolean).join(" · ") }))],
    ["Medicines", products.map((r) => ({ href: `/products/${r.id}`, title: r.name, sub: r.code }))],
    ["Sales invoices", sales.map((r) => ({ href: `/sales/${r.id}`, title: r.number, sub: `${formatDate(r.date)} · ${r.party}`, amount: r.total }))],
    ["Purchases", purchases.map((r) => ({ href: `/purchases/${r.id}`, title: r.number, sub: `${formatDate(r.date)} · ${r.party}`, amount: showCost ? r.total : undefined }))],
    ["Receipts & payments", payments.map((r) => ({ href: `/payments/${r.id}`, title: r.number, sub: `${formatDate(r.date)} ${r.party}`, amount: r.total }))],
  ];
  const any = groups.some(([, g]) => g.length);
  return (
    <div className="space-y-4">
      <PageHeader title={q ? `Search: “${q}”` : "Search"} description="Searches the records your role can see." />
      {q.length < 2 ? <EmptyState title="Type at least 2 characters in the search box" /> : !any ? <EmptyState title="Nothing found" /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {groups.filter(([, g]) => g.length).map(([title, items]) => (
            <Card key={title} title={title} padded={false}>
              <ul className="divide-y divide-line">{items.map((i) => <li key={i.href}><Link href={i.href} className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-slate-50"><span><span className="block text-sm font-semibold text-primary">{i.title}</span><span className="block text-xs text-muted">{i.sub}</span></span>{i.amount && <Money value={i.amount} className="text-sm" />}</Link></li>)}</ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
