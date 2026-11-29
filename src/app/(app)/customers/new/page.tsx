import { requireUser } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { PartyForm } from "@/components/parties/party-form";
import { todayPK } from "@/lib/dates";
import { createCustomerAction } from "../../customers/actions";
export const metadata = { title: "New customer" };
export default async function Page() {
  await requireUser("customers.manage");
  return (<div className="max-w-4xl"><PageHeader title="New customer" crumbs={[{ href: "/customers", label: "Customers" }, { label: "New" }]} />
    <PartyForm kind="customer" action={createCustomerAction} isNew today={todayPK()} redirectBase="/customers" /></div>);
}
