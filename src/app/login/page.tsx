import { redirect } from "next/navigation";
import { getSession } from "@/server/auth";
import { PRODUCT_NAME, PRODUCT_TAGLINE } from "@/lib/product";
import { LoginForm } from "./form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-navy p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-primary/40 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-accent/25 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-3">
          <img src="/brand/product-icon.svg" alt="" className="size-12" />
          <p className="text-2xl font-extrabold tracking-tight">{PRODUCT_NAME}</p>
        </div>
        <div className="relative max-w-md">
          <p className="text-3xl font-bold leading-tight">Bills, stock and customer accounts — all in one place.</p>
          <p className="mt-3 text-sm text-soft/80">Make bills, track stock and expiry, see customer balances and send bills on WhatsApp.</p>
        </div>
        <p className="relative text-xs text-soft/60">{PRODUCT_TAGLINE}</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-center gap-2 lg:hidden">
            <img src="/brand/product-icon.svg" alt="" className="size-10" />
            <p className="text-lg font-extrabold">{PRODUCT_NAME}</p>
          </div>
          <h1 className="text-xl font-bold">Sign in</h1>
          <p className="mb-6 mt-1 text-sm text-muted">Use the username and password your shop owner gave you.</p>
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
