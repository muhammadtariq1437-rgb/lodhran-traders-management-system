import Link from "next/link";
import { sql } from "drizzle-orm";
import { ShieldAlert } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { formatDate, formatDateTime, todayPK } from "@/lib/dates";
import { Badge, EmptyState, PageHeader, StatusBadge, Table, Alert } from "@/components/ui";
import { Reconcile } from "./reconcile";

export const metadata = { title: "Stock exceptions" };
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const s = await requireUser("inventory.view");
  const sp = await searchParams;
  const status = sp.status === "reconciled" ? "reconciled" : "open";
  const today = todayPK();
  const rows = await db.execute<{ id: string; variant_id: string; product: string; batch_id: string | null; batch_no: string | null; batch_qty: string | null; sale_id: string | null; sale_no: string | null; quantity: string; unit_cost: string | null; reason: string; status: string; approved: string | null; created_at: string; reconciled_at: string | null; reconciliation_notes: string | null }>(sql`
    select e.id, e.variant_id, p.name || ' — ' || v.name product, e.batch_id, b.batch_no, b.available_qty batch_qty, e.sale_id, s.number sale_no, e.quantity, e.unit_cost, e.reason, e.status, u.name approved, e.created_at, e.reconciled_at, e.reconciliation_notes
    from stock_exceptions e join product_variants v on v.id=e.variant_id join products p on p.id=v.product_id left join batches b on b.id=e.batch_id left join sales s on s.id=e.sale_id left join users u on u.id=e.approved_by
    where e.organization_id=${s.organizationId} and e.status=${status} order by e.created_at desc limit 200`);
  const variantIds = [...new Set(rows.filter((r) => !r.batch_id).map((r) => r.variant_id))];
  const batchOpts = variantIds.length ? await db.execute<{ id: string; variant_id: string; batch_no: string; available_qty: string; expiry_date: string | null }>(sql`
    select id, variant_id, batch_no, available_qty, expiry_date from batches where variant_id in ${variantIds} and status='active' and available_qty>0 and (expiry_date is null or expiry_date >= ${today})`) : [];
  const can = s.permissions.has("inventory.reconcile");
  return (
    <div className="space-y-4">
      <PageHeader title="Stock exceptions" crumbs={[{ label: "Inventory" }, { label: "Exceptions" }]} description="Authorized sales beyond available stock. Each stays open until reconciled; unknown costs remain provisional until then."
        actions={<div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">{["open", "reconciled"].map((x) => <Link key={x} href={`?status=${x}`} className={`rounded-md px-3 py-1 font-semibold capitalize ${status === x ? "bg-white shadow-sm" : "text-slate-600"}`}>{x}</Link>)}</div>} />
      {status === "open" && rows.length > 0 && <Alert tone="warning">Profit for affected invoices is flagged provisional until these are reconciled.</Alert>}
      <div className="card overflow-hidden">
        {rows.length === 0 ? <EmptyState icon={<ShieldAlert className="size-5" />} title={`No ${status} exceptions`} /> : (
          <Table><thead><tr><th className="th">Raised</th><th className="th">Medicine</th><th className="th">Invoice</th><th className="th">Batch</th><th className="th text-right">Qty short</th><th className="th">Cost</th><th className="th">Reason / approved by</th><th className="th">Status</th><th className="th" /></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td className="td text-xs">{formatDateTime(r.created_at)}</td><td className="td">{r.product}</td><td className="td">{r.sale_id ? <Link className="link" href={`/sales/${r.sale_id}`}>{r.sale_no}</Link> : "—"}</td>
              <td className="td">{r.batch_id ? <><Link className="link" href={`/inventory/batches/${r.batch_id}`}>{r.batch_no}</Link> <span className="text-xs text-muted">now {Number(r.batch_qty)}</span></> : <Badge tone="warning">no batch</Badge>}</td>
              <td className="td num text-right">{Number(r.quantity)}</td><td className="td">{r.unit_cost ? "known" : <Badge tone="warning">provisional</Badge>}</td>
              <td className="td max-w-xs text-xs">{r.reason}<br /><span className="text-muted">{r.approved ?? "—"}</span>{r.reconciliation_notes && <><br /><span className="text-success">{r.reconciliation_notes} ({r.reconciled_at ? formatDate(String(r.reconciled_at).slice(0, 10)) : ""})</span></>}</td>
              <td className="td"><StatusBadge status={r.status} /></td>
              <td className="td">{can && r.status === "open" && <Reconcile id={r.id} needsBatch={!r.batch_id} today={today} batches={batchOpts.filter((b) => b.variant_id === r.variant_id).map((b) => ({ id: b.id, label: `${b.batch_no} · avail ${Number(b.available_qty)}${b.expiry_date ? " · exp " + formatDate(b.expiry_date) : ""}` }))} />}</td></tr>)}</tbody></Table>
        )}
      </div>
    </div>
  );
}
