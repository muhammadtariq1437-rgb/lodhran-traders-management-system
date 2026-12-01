import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { Alert, Card, PageHeader } from "@/components/ui";
import { DemoReset } from "./demo-reset";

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
            <li><strong>Practical extra copy:</strong> download the weekly PDF reports (Import / export page) of parties, stock, ledgers and the journal, and keep them off-site.</li>
            <li><strong>Full logical backup:</strong> an administrator can run <code className="rounded bg-slate-100 px-1">pg_dump &quot;$DATABASE_URL_UNPOOLED&quot; &gt; backup.sql</code> from a trusted computer. See the handover guide for restore steps.</li>
          </ul>
          <Alert tone="warning">This app does not claim automated backups beyond what the hosting provider offers. Verify a test restore before go-live.</Alert>
        </div>
      </Card>
      <Card title="Demo data">
        {isDemo ? (
          <div className="space-y-3 text-sm">
            <p>This is the protected demo environment. Resetting deletes all transactions, parties and the fictional “Demo” products, then re-creates the fictional demonstration data. The 39 confirmed medicine names (and any variants you configured on them), users, roles, settings and the audit history are preserved.</p>
            {s.permissions.has("demo.reset") ? <DemoReset /> : <p className="text-muted">Only the owner can reset demo data.</p>}
          </div>
        ) : <p className="text-sm text-muted">Demo reset is disabled in production.</p>}
      </Card>
    </div>
  );
}
