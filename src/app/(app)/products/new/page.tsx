import { requireUser } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";
import { createProductAction } from "../actions";
export const metadata = { title: "New medicine" };
export default async function Page() {
  await requireUser("products.manage");
  return <div className="max-w-3xl"><PageHeader title="New medicine" crumbs={[{ href: "/products", label: "Medicines" }, { label: "New" }]} description="After creating, add variants with packaging, units, conversions and prices." /><div className="card p-5"><ProductForm action={createProductAction} isNew /></div></div>;
}
