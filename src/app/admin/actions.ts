"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { toActionError, formToObject } from "@/server/action-helpers";
import type { ActionResult } from "@/lib/errors";
import {
  assertPlatformAdmin, createBusiness, platformLogin, platformLogout, recordSubscriptionPayment, resetOwnerPassword, setBusinessStatus, updateSubscription, type PlatformAdmin,
} from "@/server/saas/platform";

async function run<T>(fn: (a: PlatformAdmin) => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try { const a = await assertPlatformAdmin(); const data = await fn(a); revalidatePath("/admin", "layout"); return { ok: true, data, message }; }
  catch (e) { return toActionError(e); }
}

export async function adminLoginAction(_: { error?: string } | undefined, fd: FormData) {
  const r = await platformLogin(String(fd.get("username") ?? ""), String(fd.get("password") ?? ""));
  if (!r.ok) return { error: r.error };
  redirect("/admin");
}
export async function adminLogoutAction() { await platformLogout(); redirect("/admin/login"); }
export async function createBusinessAction(fd: FormData) { return run((a) => createBusiness(a, formToObject(fd) as never), "Business created."); }
export async function updateSubscriptionAction(id: string, fd: FormData) { return run(async (a) => { await updateSubscription(a, id, formToObject(fd) as never); return {}; }, "Subscription saved."); }
export async function recordPaymentAction(id: string, fd: FormData) { return run(async (a) => { await recordSubscriptionPayment(a, id, formToObject(fd) as never); return {}; }, "Payment recorded. Paid-until date updated."); }
export async function setStatusAction(id: string, status: "active" | "suspended", reason: string) { return run(async (a) => { await setBusinessStatus(a, id, status, reason); return {}; }, status === "suspended" ? "Account paused (read-only)." : "Account active again."); }
export async function resetOwnerPasswordAction(id: string) { return run((a) => resetOwnerPassword(a, id), "New temporary password created."); }
