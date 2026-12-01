import { sql } from "drizzle-orm";
import { say, sayAction } from "@/lib/words";
import { db } from "@/db";
import { requireUser } from "@/server/auth";
import { resolvePeriod, formatDateTime } from "@/lib/dates";
import { paging, likePattern } from "@/lib/paging";
import { Badge, EmptyState, PageHeader, Pagination, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export const metadata = { title: "Activity log" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("audit.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const { page, limit, offset } = paging(sp, 50);
  const q = sp.q?.trim();
  const where = sql`a.organization_id=${s.organizationId} and (a.created_at at time zone 'Asia/Karachi')::date between ${p.from} and ${p.to}
    ${q ? sql`and (a.action ilike ${likePattern(q)} or a.entity ilike ${likePattern(q)} or coalesce(a.reference,'') ilike ${likePattern(q)} or coalesce(a.reason,'') ilike ${likePattern(q)} or coalesce(u.name,'') ilike ${likePattern(q)})` : sql``}
    ${sp.entity ? sql`and a.entity=${sp.entity}` : sql``}`;
  const rows = await db.execute<{ id: number; created_at: string; user: string | null; action: string; entity: string; entity_id: string | null; reference: string | null; reason: string | null; old_values: unknown; new_values: unknown; ip: string | null }>(sql`
    select a.id, a.created_at, u.name "user", a.action, a.entity, a.entity_id, a.reference, a.reason, a.old_values, a.new_values, a.ip from audit_logs a left join users u on u.id=a.user_id where ${where} order by a.id desc limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number }>(sql`select count(*)::int n from audit_logs a left join users u on u.id=a.user_id where ${where}`);
  const entities = await db.execute<{ entity: string }>(sql`select distinct entity from audit_logs where organization_id=${s.organizationId} order by 1`);
  const tone = (a: string) => (/void|reset|override|failed|role|password/.test(a) ? "warning" : /posted|created|login$/.test(a) ? "success" : "neutral") as "warning" | "success" | "neutral";
  return (
    <div>
      <PageHeader title="Activity log" crumbs={[{ label: "Administration" }, { label: "Activity log" }]} description="Every change made in the app, by whom and when. It cannot be edited." />
      <div className="card overflow-hidden">
        <FilterBar period placeholder="Search activity, number, reason, user…" selects={[{ name: "entity", label: "Record", options: entities.map((e) => ({ value: e.entity, label: say(e.entity) })) }]} />
        {rows.length === 0 ? <EmptyState title="No audit events in this period" /> : (
          <Table><thead><tr><th className="th">When</th><th className="th">User</th><th className="th">Action</th><th className="th">Record</th><th className="th">Reference</th><th className="th">Reason</th><th className="th">Details</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="align-top"><td className="td whitespace-nowrap text-xs">{formatDateTime(r.created_at)}</td><td className="td">{r.user ?? "—"}</td><td className="td"><Badge tone={tone(r.action)}>{sayAction(r.action)}</Badge></td>
                <td className="td text-xs">{say(r.entity)}</td><td className="td text-xs">{r.reference}</td><td className="td max-w-xs text-xs">{r.reason}</td>
                <td className="td text-xs">{(r.old_values || r.new_values) ? <details><summary className="cursor-pointer text-primary">view</summary><pre className="mt-1 max-h-64 max-w-md overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-[10px]">{r.old_values ? `OLD ${JSON.stringify(r.old_values, null, 1)}\n` : ""}{r.new_values ? `NEW ${JSON.stringify(r.new_values, null, 1)}` : ""}</pre></details> : null}{r.ip && <span className="block text-muted">{r.ip}</span>}</td></tr>))}</tbody></Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}
