import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { Alert, Card, PageHeader } from "@/components/ui";
import { DemoReset, StartFresh } from "./demo-reset";

export const metadata = { title: "Backup & demo" };
export default async function Page() {
  const s = await requireUser("settings.manage");
  const settings = await getSettings(db, s.organizationId);
  const isDemo = process.env.APP_ENV !== "production" && settings.demo.enabled;
  return (
    <div className="space-y-4">
      <PageHeader title="Backup & demo" crumbs={[{ label: "Administration" }, { label: "Backup & demo" }]} />
      <Card title="Backups">
        <div className="space-y-2 text-sm">
          <p>All business data lives in the managed PostgreSQL database. Backups are provided by the database host, not by this app:</p>
          <ul className="list-inside list-disc space-y-1 text-slate-700">
            <li><strong>Neon (free plan):</strong> point-in-time restore for a limited history window (check your plan&apos;s current limit in the Neon console). Restores are made into a new branch, so production is never overwritten blindly.</li>
            <li><strong>Practical extra copy:</strong> download the weekly PDF reports (Import / download page) of customers, suppliers, stock and accounts, and keep a copy safe outside the shop.</li>
            <li><strong>Full logical backup:</strong> an administrator can run <code className="rounded bg-slate-100 px-1">pg_dump &quot;$DATABASE_URL_UNPOOLED&quot; &gt; backup.sql</code> from a trusted computer. See the handover guide for restore steps.</li>
          </ul>
          <Alert tone="warning">Backups are made by the database company. Ask your developer to test a restore once.</Alert>
        </div>
      </Card>
      {settings.demo.enabled && (
        <Card title="Start using real data">
          <div className="space-y-3 text-sm">
            <p>Ready to enter your real bills? This removes <strong>all demo data</strong>: demo customers, suppliers, bills, payments, expenses, stock, and all medicine packings and rates. It keeps your logins, your business settings and your 39 medicine names. The DEMO banner goes away.</p>
            <Alert tone="danger">This cannot be undone. Do it only once, before entering real data.</Alert>
            {s.permissions.has("demo.reset") ? <StartFresh /> : <p className="text-muted">Only the owner can do this.</p>}
          </div>
        </Card>
      )}
      <Card title="Demo data">
        {isDemo ? (
          <div className="space-y-3 text-sm">
            <p>This is the protected demo environment. Resetting deletes all transactions, parties and the fictional “Demo” products, then re-creates the fictional demonstration data. The 39 confirmed medicine names (and any variants you configured on them), users, roles, settings and the audit history are preserved.</p>
            {s.permissions.has("demo.reset") ? <DemoReset /> : <p className="text-muted">Only the owner can reset demo data.</p>}
          </div>
        ) : <p className="text-sm text-muted">{settings.demo.enabled ? "Demo reset is disabled in production." : "Demo data was removed. This system holds your real data."}</p>}
      </Card>
    </div>
  );
}
