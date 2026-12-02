import { requireUser } from "@/server/auth";
import { NAV } from "@/lib/nav";
import { Shell } from "@/components/layout/shell";
import { alertCount } from "@/server/queries/alerts";
import { getSettings } from "@/server/core/settings";
import { db } from "@/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAccess } from "@/server/saas/access";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireUser();
  const path = (await headers()).get("x-pathname") ?? "";
  if (s.mustChangePassword) {
    if (path !== "/account") redirect("/account");
    // No menu until the temporary password is changed: menu links pre-load pages that would all bounce back here.
    return <main className="mx-auto max-w-xl p-6">{children}</main>;
  }
  const nav = NAV.map((sec) => ({ ...sec, items: sec.items.filter((i) => s.permissions.has(i.perm)) })).filter((sec) => sec.items.length);
  const [alerts, settings, access] = await Promise.all([s.permissions.has("inventory.view") ? alertCount(s.organizationId) : Promise.resolve(0), getSettings(db, s.organizationId), getAccess(s.organizationId)]);
  const quick = [
    s.permissions.has("sales.create") && { href: "/pos", label: "New bill", icon: "ShoppingCart" },
    s.permissions.has("purchases.create") && { href: "/purchases/new", label: "Add stock (purchase)", icon: "PackagePlus" },
    s.permissions.has("payments.receive") && { href: "/payments/new?kind=receipt", label: "Receive payment", icon: "HandCoins" },
    s.permissions.has("payments.pay") && { href: "/payments/new?kind=supplier_payment", label: "Pay supplier", icon: "Banknote" },
    s.permissions.has("customers.manage") && { href: "/customers/new", label: "New customer", icon: "UserPlus" },
    s.permissions.has("expenses.manage") && { href: "/expenses/new", label: "Record expense", icon: "Wallet" },
  ].filter(Boolean) as { href: string; label: string; icon: string }[];
  const demo = process.env.APP_ENV !== "production" && settings.demo.enabled;
  const brand = { name: settings.business.name, tagline: settings.business.tagline };
  const notice = access.mode === "full" ? null : { tone: access.mode, text: access.message ?? "" };
  return <Shell nav={nav} user={{ name: s.name, role: s.roleName }} alerts={alerts} quickActions={quick} demo={demo} brand={brand} notice={notice}>{children}</Shell>;
}
