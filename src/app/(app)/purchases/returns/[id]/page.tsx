import Link from "next/link";
import { say, sayAction } from "@/lib/words";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { Printer } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatQty } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Card, DL, Money, PageHeader, StatusBadge, Table } from "@/components/ui";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("purchases.view");
  const showAmt = false || s.permissions.has("costs.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [r] = await db.execute<{ id: string; number: string; date: string; reason: string; total: string; settlement: string; status: string; party: string; party_id: string; doc: string; doc_id: string; created_at: string }>(sql`
    select r.id, r.number, r.date, r.reason, r.total, r.settlement, r.status, r.created_at, pt.name party, pt.id party_id, d.number doc, d.id doc_id
    from purchase_returns r join suppliers pt on pt.id=r.supplier_id join purchases d on d.id=r.purchase_id where r.id=${id} and r.organization_id=${s.organizationId}`);
  if (!r) notFound();
  const lines = await db.execute<{ product: string; variant: string; batch_no: string | null; base_quantity: string; amount: string; disposition: string | null }>(sql`
    select p.name product, v.name variant, b.batch_no, l.base_quantity, l.amount, null::text disposition from purchase_return_lines l join product_variants v on v.id=l.variant_id join products p on p.id=v.product_id left join batches b on b.id=l.batch_id where l.return_id=${id}`);
  const items: [string, React.ReactNode][] = [["Customer / supplier", <Link key="p" className="link" href={`/suppliers/${r.party_id}`}>{r.party}</Link>], ["Original bill", <Link key="d" className="link" href={`/purchases/${r.doc_id}`}>{r.doc}</Link>], ["Reason", r.reason], ["How it was settled", r.settlement === "refund" ? "Refunded" : "Balance adjusted"]];
  if (showAmt) items.push(["Amount", <Money key="t" value={r.total} />]);
  return (
    <div className="space-y-4">
      <PageHeader title={`Return ${r.number}`} crumbs={[{ href: "/purchases/returns", label: "Purchase returns" }, { label: r.number }]} description={<span className="flex items-center gap-2"><StatusBadge status={r.status} />{formatDate(r.date)} · saved {formatDateTime(r.created_at)}</span>}
        actions={showAmt && <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/purchase-return/${id}`} target="_blank" rel="noopener"><Printer className="size-4" />PDF</a>} />
      <Card title="Details"><DL items={items} /></Card>
      <Card title="Lines" padded={false}><Table><thead><tr><th className="th">Medicine</th><th className="th">Batch</th><th className="th text-right">Qty (smallest unit)</th><th className="th">Condition</th>{showAmt && <th className="th text-right">Amount</th>}</tr></thead>
        <tbody>{lines.map((l, i) => <tr key={i}><td className="td">{l.product} <span className="text-muted">{l.variant}</span></td><td className="td">{l.batch_no ?? "removed as loss"}</td><td className="td num text-right">{formatQty(l.base_quantity)}</td><td className="td capitalize">{l.disposition ? say(l.disposition) : "returned to supplier"}</td>{showAmt && <td className="td text-right"><Money value={l.amount} /></td>}</tr>)}</tbody></Table></Card>
    </div>
  );
}
