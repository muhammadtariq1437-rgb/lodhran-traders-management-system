import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { stockAlerts } from "@/server/queries/alerts";
import { getSettings } from "@/server/core/settings";
import { Badge, Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Expiry & reorder alerts" };
export default async function Page() {
  const s = await requireUser("inventory.view");
  const [alerts, settings] = await Promise.all([stockAlerts(s.organizationId), getSettings(db, s.organizationId)]);
  const groups: [string, string[]][] = [["Critical", ["negative", "expired", "exception"]], ["Expiry warnings", ["expiring"]], ["Quarantined", ["quarantined"]], ["Stock levels", ["out_of_stock", "low_stock"]]];
  return (
    <div className="space-y-4">
      <PageHeader title="Expiry & reorder alerts" crumbs={[{ label: "Inventory" }, { label: "Alerts" }]} description={`Expiry warnings at ${settings.inventory.expiryWarningDays.join(" / ")} days (configurable in settings). Computed live from batches.`} />
      {alerts.length === 0 && <Card><p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="size-4" />No alerts. Everything is in stock and in date.</p></Card>}
      {groups.map(([title, kinds]) => {
        const items = alerts.filter((a) => kinds.includes(a.kind));
        if (!items.length) return null;
        return (
          <Card key={title} title={`${title} (${items.length})`} padded={false}>
            <ul className="divide-y divide-line">
              {items.map((a, i) => (
                <li key={i}><Link href={a.href} className="flex items-start gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${a.severity === "critical" ? "text-danger" : a.severity === "warning" ? "text-warning" : "text-primary"}`} />
                  <span className="flex-1 text-sm"><span className="font-semibold">{a.title}</span> <span className="text-muted">— {a.detail}</span></span>
                  <Badge tone={a.severity === "critical" ? "danger" : a.severity === "warning" ? "warning" : "info"}>{a.severity}</Badge>
                </Link></li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
