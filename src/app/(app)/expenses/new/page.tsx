import { requireUser } from "@/server/auth";
import { financeLookups } from "@/server/queries/lookups";
import { todayPK } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { ExpenseForm } from "../expense-form";
import { createExpenseAction } from "../../payments/actions";
export const metadata = { title: "Record expense" };
export default async function Page() {
  const s = await requireUser("expenses.manage");
  const l = await financeLookups(s.organizationId);
  return <div className="max-w-3xl"><PageHeader title="Record expense" crumbs={[{ href: "/expenses", label: "Expenses" }, { label: "New" }]} /><ExpenseForm action={createExpenseAction} {...l} today={todayPK()} /></div>;
}
