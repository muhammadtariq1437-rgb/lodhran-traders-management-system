import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePlatformAdmin, listBusinesses } from "@/server/saas/platform";
import { accessFor } from "@/lib/access";
import { formatDate, todayPK } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, Stat, Table } from "@/components/ui";

export const metadata = { title: "Businesses" };
const PLAN: Record<string, string> = { trial: "Free trial", basic: "Basic", business: "Business", lifetime: "One-time", founder: "Founder (free)" };
const BILL: Record<string, string> = { monthly: "monthly", yearly: "yearly", one_time: "one-time + yearly hosting", free: "free" };

export default async function Page() {
  await requirePlatformAdmin();
  const rows = await listBusinesses(); const today = todayPK();
  const withAccess = rows.map((r) => ({ ...r, access: accessFor(r.status ? { status: r.status, paidUntil: r.paid_until, graceDays: r.grace_days ?? 7 } : null, today) }));
  const monthly = rows.reduce((a, r) => a + (r.status === "active" ? (r.billing === "monthly" ? Number(r.price) : r.billing === "yearly" ? Number(r.price) / 12 : 0) : 0), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Businesses" description="Every shop using the software, its plan and whether it has paid."
        actions={<ButtonLink href="/admin/new"><Plus className="size-4" />New business</ButtonLink>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Businesses" value={rows.length} />
        <Stat label="Need to pay soon / late" value={withAccess.filter((r) => r.access.mode === "warn").length} tone="warning" />
        <Stat label="Read-only (unpaid or paused)" value={withAccess.filter((r) => r.access.mode === "readonly").length} tone="danger" />
        <Stat label="Expected per month" value={formatMoney(monthly)} sub="monthly plans + yearly ÷ 12" />
      </div>
      <Card padded={false}>
        {rows.length === 0 ? <EmptyState title="No businesses yet" action={<ButtonLink href="/admin/new">New business</ButtonLink>} /> : (
          <Table>
            <thead><tr><th className="th">Business</th><th className="th">Owner login</th><th className="th">Plan</th><th className="th">Paid until</th><th className="th">Status</th><th className="th text-right">Bills</th><th className="th">Last used</th></tr></thead>
            <tbody>
              {withAccess.map((r) => (
                <tr key={r.id} className="tr">
                  <td className="td"><Link className="link font-semibold" href={`/admin/${r.id}`}>{r.name}</Link><div className="text-xs text-muted">{r.phone ?? ""}</div></td>
                  <td className="td font-mono text-xs">{r.owner ?? "—"}</td>
                  <td className="td">{PLAN[r.plan ?? ""] ?? r.plan ?? "—"}<div className="text-xs text-muted">{r.price && Number(r.price) > 0 ? `${formatMoney(r.price)} · ` : ""}{BILL[r.billing ?? ""] ?? ""}</div></td>
                  <td className="td">{r.paid_until ? formatDate(r.paid_until) : "No end date"}</td>
                  <td className="td">{r.access.mode === "readonly" ? <Badge tone="danger">read-only</Badge> : r.access.mode === "warn" ? <Badge tone="warning">pay soon</Badge> : <Badge tone="success">active</Badge>}</td>
                  <td className="td num text-right">{r.bills}</td>
                  <td className="td text-xs">{r.last_login ? formatDate(r.last_login.slice(0, 10)) : "never"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
