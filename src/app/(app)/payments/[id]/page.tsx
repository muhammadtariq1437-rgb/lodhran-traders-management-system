import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { Printer } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { waLink } from "@/lib/whatsapp";
import { Alert, Card, DL, Money, PageHeader, StatusBadge, Table } from "@/components/ui";
import { ReasonAction } from "@/components/client/forms";
import { ShareDocument } from "@/components/client/share";
import { voidPaymentAction } from "../actions";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("payments.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [p] = await db.execute<{ id: string; number: string; kind: string; date: string; amount: string; method: string; reference: string | null; narration: string | null; notes: string | null; status: string; source_type: string | null; source_id: string | null; party: string; party_type: string; party_id: string; phone: string | null; account: string; created_at: string; user: string | null }>(sql`
    select p.*, coalesce(c.name, sp.name) party, coalesce(c.whatsapp, c.phone, sp.whatsapp, sp.phone) phone, m.name account, u.name "user"
    from payments p left join customers c on c.id=p.party_id and p.party_type='customer' left join suppliers sp on sp.id=p.party_id and p.party_type='supplier'
    join money_accounts m on m.id=p.money_account_id left join users u on u.id=p.created_by where p.id=${id} and p.organization_id=${s.organizationId}`);
  if (!p) notFound();
  const allocs = await db.execute<{ doc_id: string; number: string; amount: string; type: string }>(sql`select pa.document_id doc_id, coalesce(s.number, pu.number) number, pa.amount, pa.document_type type from payment_allocations pa left join sales s on s.id=pa.document_id left join purchases pu on pu.id=pa.document_id where pa.payment_id=${id}`);
  const title = { receipt: "Receipt", supplier_payment: "Supplier payment", customer_refund: "Refund to customer", supplier_refund: "Refund from supplier" }[p.kind] ?? "Payment";
  const summary = `${p.party}: ${title.toLowerCase()} ${p.number} of ${formatMoney(p.amount)} on ${formatDate(p.date)}. — Lodhran Traders`;
  return (
    <div className="space-y-4">
      <PageHeader title={`${title} ${p.number}`} crumbs={[{ href: "/payments", label: "Receipts & payments" }, { label: p.number }]}
        description={<span className="flex items-center gap-2"><StatusBadge status={p.status} />{formatDate(p.date)} · recorded by {p.user ?? "system"} {formatDateTime(p.created_at)}</span>}
        actions={<>
          <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50" href={`/api/pdf/payment/${id}?size=A5`} target="_blank" rel="noopener"><Printer className="size-4" />Voucher</a>
          {p.status === "posted" && !p.source_type && s.permissions.has("payments.correct") && <ReasonAction label="Void" title={`Void ${p.number}`} action={voidPaymentAction.bind(null, id)} confirmLabel="Void" description="The journal is reversed; the party balance and account balance are restored. The record is kept for audit." />}
        </>} />
      {p.source_type && <Alert tone="info">Recorded as part of a {p.source_type.replace("_", " ")}. To change it, correct that document.</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Details"><DL items={[["Party", <Link key="p" className="link" href={`/${p.party_type}s/${p.party_id}`}>{p.party}</Link>], ["Amount", <Money key="a" value={p.amount} />], ["Account", p.account], ["Method", p.method.replace("_", " ")], ["Reference", p.reference], ["Narration", p.narration], ["Notes", p.notes]]} />
          {p.party_type === "customer" && <div className="mt-3"><ShareDocument pdfUrl={`/api/pdf/payment/${id}?size=A5`} fileName={`${p.number}.pdf`} waHref={waLink(p.phone, summary)} summary={summary} /></div>}</Card>
        <Card title="Allocations" padded={false}>{allocs.length === 0 ? <p className="p-4 text-sm text-muted">Not allocated to specific invoices — applied to the general balance.</p> : (
          <Table><tbody>{allocs.map((a) => <tr key={a.doc_id}><td className="td"><Link className="link" href={`/${a.type === "sale" ? "sales" : "purchases"}/${a.doc_id}`}>{a.number}</Link></td><td className="td text-right"><Money value={a.amount} /></td></tr>)}</tbody></Table>)}</Card>
      </div>
    </div>
  );
}
