import Link from "next/link";
import { PRODUCT_NAME } from "@/lib/product";
import { getPlatformAdmin } from "@/server/saas/platform";
import { adminLogoutAction } from "./actions";

export const metadata = { title: { default: "Admin", template: `%s · Admin · ${PRODUCT_NAME}` }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const a = await getPlatformAdmin();
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="flex h-14 items-center gap-3 bg-navy px-4 text-white">
        <img src="/brand/product-icon.svg" alt="" className="size-8" />
        <Link href="/admin" className="font-extrabold">{PRODUCT_NAME} <span className="font-semibold text-soft/80">· Admin</span></Link>
        {a && (
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="text-soft/80">{a.name}</span>
            <form action={adminLogoutAction}><button className="rounded-md bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Sign out</button></form>
          </div>
        )}
      </header>
      <main className="mx-auto max-w-6xl p-4 sm:p-6">{children}</main>
    </div>
  );
}
