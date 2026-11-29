import { redirect } from "next/navigation";
import { getSession } from "@/server/auth";
import { LoginForm } from "./form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  const demo = process.env.APP_ENV !== "production";
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-navy p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-primary/40 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-accent/25 blur-3xl" aria-hidden />
        <img src="/brand/logo-horizontal-dark.svg" alt="Lodhran Traders — Dealers in All Kinds of Poultry Medicines" className="relative w-[380px]" />
        <div className="relative max-w-md">
          <p className="text-3xl font-bold leading-tight">Sales, stock, batches and ledgers — in one trusted place.</p>
          <p className="mt-3 text-sm text-soft/80">Manual batch selection with expiry safety, accurate double-entry balances and branded invoices you can share on WhatsApp.</p>
        </div>
        <p className="relative text-xs text-soft/60">Dr M Faheem · 0304-4294952 · 0340-8883009</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <img src="/brand/logo-stacked.svg" alt="Lodhran Traders" className="mx-auto mb-6 w-60 lg:hidden" />
          <h1 className="text-xl font-bold">Sign in</h1>
          <p className="mb-6 mt-1 text-sm text-muted">Authorized staff only. Accounts are created by the owner.</p>
          <LoginForm />
          {demo && <p className="mt-6 rounded-lg border border-amber-200 bg-warning-bg px-3 py-2 text-xs text-amber-900">Protected demo environment with fictional data. Demo credentials are shared privately by the administrator.</p>}
        </div>
      </div>
    </div>
  );
}
