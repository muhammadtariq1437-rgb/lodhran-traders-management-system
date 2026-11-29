import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { formatDateTime } from "@/lib/dates";
import { Badge, Card, Field, Input, PageHeader, Select, StatusBadge, Table } from "@/components/ui";
import { ActionForm } from "@/components/client/forms";
import { TempPasswordButton, NewUserForm } from "./user-client";
import { rolePermissionsAction, updateUserAction } from "../actions";

export const metadata = { title: "Users & roles" };
export default async function Page() {
  const s = await requireUser("users.manage");
  const roles = await db.select().from(schema.roles).where(eq(schema.roles.organizationId, s.organizationId));
  const users = await db.execute<{ id: string; name: string; username: string; email: string | null; role_id: string; role: string; active: boolean; last_login_at: string | null; must_change_password: boolean }>(sql`
    select u.id, u.name, u.username, u.email, u.role_id, r.name role, u.active, u.last_login_at, u.must_change_password from users u join roles r on r.id=u.role_id where u.organization_id=${s.organizationId} order by u.name`);
  return (
    <div className="space-y-4">
      <PageHeader title="Users & roles" crumbs={[{ label: "Administration" }, { label: "Users & roles" }]} description="No public registration. The owner creates accounts and shares temporary passwords privately; users must change them at first sign-in." />
      <Card title="Users" padded={false}>
        <Table>
          <thead><tr><th className="th">Name</th><th className="th">Username</th><th className="th">Role</th><th className="th">Last login</th><th className="th">Status</th><th className="th">Edit</th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td className="td font-medium">{u.name}{u.id === s.userId && <Badge className="ml-1.5">you</Badge>}</td><td className="td">{u.username}</td><td className="td">{u.role}</td>
              <td className="td text-xs">{u.last_login_at ? formatDateTime(u.last_login_at) : "never"}{u.must_change_password && <Badge tone="warning" className="ml-1">temp password</Badge>}</td>
              <td className="td"><StatusBadge status={u.active ? "active" : "inactive"} /></td>
              <td className="td">
                <details><summary className="cursor-pointer text-sm text-primary">Edit</summary>
                  <div className="mt-2 w-80"><ActionForm action={updateUserAction.bind(null, u.id)}>
                    <div className="grid gap-2"><Field label="Name"><Input name="name" defaultValue={u.name} /></Field><Field label="Username"><Input name="username" defaultValue={u.username} /></Field>
                      <Field label="Email"><Input name="email" defaultValue={u.email ?? ""} /></Field>
                      <Field label="Role"><Select name="roleId" defaultValue={u.role_id}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={u.active} />Active (inactive users are signed out)</label></div>
                  </ActionForm>
                  <div className="mt-2"><TempPasswordButton userId={u.id} /></div></div>
                </details>
              </td>
            </tr>))}</tbody>
        </Table>
      </Card>
      <Card title="Add user"><NewUserForm roles={roles.map((r) => ({ id: r.id, name: r.name }))} /></Card>
      <Card title="Role permissions" padded={false}>
        <div className="grid gap-0 divide-y divide-line">
          {roles.map((r) => (
            <details key={r.id} className="p-4">
              <summary className="cursor-pointer"><span className="font-semibold">{r.name}</span> <span className="text-sm text-muted">— {r.description} ({(r.permissions as string[]).length} permissions)</span></summary>
              {r.key === "owner" ? <p className="mt-2 text-sm text-muted">The owner always has every permission.</p> : (
                <ActionForm action={rolePermissionsAction.bind(null, r.id)} submitLabel="Save permissions" className="mt-3">
                  <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {Object.entries(PERMISSIONS).map(([k, label]) => (
                      <label key={k} className="flex items-start gap-2 text-sm"><input type="checkbox" name="perm" value={k} defaultChecked={(r.permissions as string[]).includes(k)} className="mt-0.5" /><span>{label} <span className="text-xs text-muted">({k})</span></span></label>
                    ))}
                  </div>
                </ActionForm>
              )}
            </details>
          ))}
        </div>
      </Card>
    </div>
  );
}
