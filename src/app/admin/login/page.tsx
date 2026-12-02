import { redirect } from "next/navigation";
import { getPlatformAdmin } from "@/server/saas/platform";
import { AdminLoginForm } from "./form";

export const metadata = { title: "Admin sign in" };
export default async function Page() {
  if (await getPlatformAdmin()) redirect("/admin");
  return (
    <div className="mx-auto mt-10 max-w-sm card p-6">
      <h1 className="text-xl font-bold">Admin sign in</h1>
      <p className="mb-5 mt-1 text-sm text-muted">For the software owner only. Shop owners sign in at the normal login page.</p>
      <AdminLoginForm />
    </div>
  );
}
