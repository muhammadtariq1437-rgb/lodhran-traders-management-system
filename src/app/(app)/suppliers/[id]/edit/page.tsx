import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { PartyForm } from "@/components/parties/party-form";
import { todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import { updateSupplierAction } from "../../../customers/actions";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("suppliers.manage");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const row = await db.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, id), eq(schema.suppliers.organizationId, s.organizationId)) });
  if (!row) notFound();
  return (<div className="max-w-4xl"><PageHeader title={`Edit ${row.name}`} crumbs={[{ href: "/suppliers", label: "Suppliers" }, { href: `/suppliers/${id}`, label: row.code }, { label: "Edit" }]} description="Opening balances are posted separately and cannot be edited here." />
    <PartyForm kind="supplier" action={updateSupplierAction.bind(null, id)} isNew={false} today={todayPK()} redirectBase="/suppliers" values={row as never} /></div>);
}
