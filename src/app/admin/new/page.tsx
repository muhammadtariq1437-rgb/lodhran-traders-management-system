import { requirePlatformAdmin } from "@/server/saas/platform";
import { Card, PageHeader } from "@/components/ui";
import { NewBusinessForm } from "./form";

export const metadata = { title: "New business" };
export default async function Page() {
  await requirePlatformAdmin();
  return (
    <div className="space-y-4">
      <PageHeader title="New business" crumbs={[{ href: "/admin", label: "Businesses" }, { label: "New" }]}
        description="Creates a complete, empty shop with its own owner login. The owner must change the temporary password at first sign-in." />
      <Card><NewBusinessForm /></Card>
    </div>
  );
}
