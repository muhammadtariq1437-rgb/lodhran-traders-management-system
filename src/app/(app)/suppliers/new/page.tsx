import { requireUser } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { PartyForm } from "@/components/parties/party-form";
import { todayPK } from "@/lib/dates";
import { createSupplierAction } from "../../customers/actions";
export const metadata = { title: "New supplier" };
export default async function Page() {
  await requireUser("suppliers.manage");
  return (<div className="max-w-4xl"><PageHeader title="New supplier" crumbs={[{ href: "/suppliers", label: "Suppliers" }, { label: "New" }]} />
    <PartyForm kind="supplier" action={createSupplierAction} isNew today={todayPK()} redirectBase="/suppliers" /></div>);
}
