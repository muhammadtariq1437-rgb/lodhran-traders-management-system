import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { formatDate, formatDateTime, todayPK } from "@/lib/dates";
import { D } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Alert, ButtonLink, Card, DL, Money, PageHeader, Qty, StatusBadge, Table, Badge } from "@/components/ui";

const SRC: Record<string, string> = { purchase: "/purchases/", sale: "/sales/", sale_return: "/sales/returns/", purchase_return: "/purchases/returns/", sale_void: "/sales/", purchase_void: "/purchases/" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("inventory.view");
  const canCost = s.permissions.has("costs.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [b] = await db.execute<{ id: string; batch_no: string; product: string; product_id: string; variant: string; unit: string; supplier: string | null; supplier_id: string | null; purchase_id: string | null; purchase_no: string | null; received_date: string; mfg_date: string | null; expiry_date: string | null; received_qty: string; available_qty: string; unit_cost: string | null; sale_rate: string | null; status: string; location: string | null; notes: string | null; cost_provisional: boolean }>(sql`
    select b.*, p.name product, p.id product_id, v.name variant, u.name unit, sp.name supplier, pu.number purchase_no from batches b join product_variants v on v.id=b.variant_id join products p on p.id=v.product_id join units u on u.id=v.base_unit_id
    left join suppliers sp on sp.id=b.supplier_id left join purchases pu on pu.id=b.purchase_id where b.id=${id} and b.organization_id=${s.organizationId}`);
  if (!b) notFound();
  const moves = await db.execute<{ date: string; type: string; quantity: string; unit_cost: string | null; value: string | null; source_type: string; source_id: string | null; reason: string | null; created_at: string; user: string | null }>(sql`
    select m.date, m.type, m.quantity, m.unit_cost, m.value, m.source_type, m.source_id, m.reason, m.created_at, u.name "user" from stock_movements m left join users u on u.id=m.created_by where m.batch_id=${id} order by m.date, m.created_at`);
  const sumMoves = moves.reduce((a, m) => a.plus(m.quantity), D(0));
  const expired = b.expiry_date && b.expiry_date < todayPK();
  const adj = s.permissions.has("inventory.adjust");
  let running = D(0);
  return (
    <div className="space-y-4">
      <PageHeader title={`Batch ${b.batch_no}`} crumbs={[{ href: "/inventory", label: "Stock" }, { label: b.batch_no }]} description={<span className="flex items-center gap-2"><StatusBadge status={expired && b.status === "active" ? "expired" : b.status} />{b.product} · {b.variant}</span>}
        actions={adj && <>
          {b.status === "active" && <ButtonLink variant="secondary" href={`/inventory/adjustments/new?batch=${id}&type=quarantine`}>Quarantine</ButtonLink>}
          {b.status === "quarantined" && !expired && <ButtonLink variant="secondary" href={`/inventory/adjustments/new?batch=${id}&type=release`}>Release</ButtonLink>}
          <ButtonLink variant="secondary" href={`/inventory/adjustments/new?batch=${id}&type=${expired ? "expiry" : "damage"}`}>Write off</ButtonLink>
          <ButtonLink variant="secondary" href={`/inventory/adjustments/new?batch=${id}&type=disposal`}>Dispose</ButtonLink>
          {b.purchase_id && s.permissions.has("purchases.return") && <ButtonLink variant="secondary" href={`/purchases/${b.purchase_id}/return`}>Return to supplier</ButtonLink>}
        </>} />
      {expired && <Alert tone="danger" title="Expired — blocked from sale">Expired medicines cannot be sold for poultry use, even with an override. Quarantine, dispose, write off or return to the supplier.</Alert>}
      {!D(sumMoves).eq(D(b.available_qty)) && <Alert tone="danger" title="Reconciliation mismatch">Movements total {sumMoves.toString()} but the batch shows {b.available_qty}. Report this to the administrator.</Alert>}
      <Card title="Batch details"><DL items={[["Medicine", <Link key="p" className="link" href={`/products/${b.product_id}`}>{b.product} — {b.variant}</Link>], ["Supplier", b.supplier_id ? <Link key="s" className="link" href={`/suppliers/${b.supplier_id}`}>{b.supplier}</Link> : "—"], ["Purchase", b.purchase_id ? <Link key="pu" className="link" href={`/purchases/${b.purchase_id}`}>{b.purchase_no}</Link> : "Opening stock / return"],
        ["Received", `${formatDate(b.received_date)} · ${Number(b.received_qty)} ${b.unit}`], ["Mfg / expiry", `${b.mfg_date ? formatDate(b.mfg_date) : "—"} / ${b.expiry_date ? formatDate(b.expiry_date) : "—"}`], ["Available", <Qty key="q" value={b.available_qty} unit={b.unit} />],
        ...(canCost ? [["Unit cost (actual)", b.unit_cost ? <Money key="c" value={b.unit_cost} /> : <Badge key="c" tone="warning">unknown — provisional</Badge>] as [string, React.ReactNode]] : []), ["Sale rate", b.sale_rate ? <Money key="r" value={b.sale_rate} /> : "default"], ["Location", b.location], ["Notes", b.notes]]} /></Card>
      <Card title="Movement ledger" padded={false}>
        <Table><thead><tr><th className="th">Date</th><th className="th">Type</th><th className="th">Source</th><th className="th text-right">Qty</th><th className="th text-right">Running</th>{canCost && <th className="th text-right">Value</th>}<th className="th">Reason</th><th className="th">By</th></tr></thead>
          <tbody>{moves.map((m, i) => { running = running.plus(m.quantity); return (
            <tr key={i}><td className="td num">{formatDate(m.date)}</td><td className="td"><Badge tone={D(m.quantity).gt(0) ? "success" : D(m.quantity).lt(0) ? "danger" : "neutral"}>{m.type.replace("_", " ")}</Badge></td>
              <td className="td">{m.source_id && SRC[m.source_type] ? <Link className="link" href={`${SRC[m.source_type]}${m.source_id}`}>{m.source_type.replace("_", " ")}</Link> : m.source_type.replace("_", " ")}</td>
              <td className="td num text-right">{D(m.quantity).gt(0) ? "+" : ""}{Number(m.quantity)}</td><td className="td num text-right">{running.toString()}</td>{canCost && <td className="td text-right">{m.value ? <Money value={m.value} /> : "—"}</td>}
              <td className="td max-w-xs truncate">{m.reason}</td><td className="td text-xs">{m.user ?? "system"}<br /><span className="text-muted">{formatDateTime(m.created_at)}</span></td></tr>); })}</tbody></Table>
      </Card>
    </div>
  );
}
