"use server";
import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action-helpers";
import { correctPurchase, postPurchase, postPurchaseReturn, voidPurchase, type PurchaseInput } from "@/server/purchasing/purchases";

export async function postPurchaseAction(input: PurchaseInput) {
  const r = await runAction(["purchases.create"], (ctx) => postPurchase(ctx, input), "Purchase posted and stock received.");
  if (r.ok) revalidatePath("/");
  return r;
}
export async function correctPurchaseAction(id: string, reason: string, input: PurchaseInput) {
  return runAction(["purchases.correct"], (ctx) => correctPurchase(ctx, id, reason, input), "Purchase corrected. The original is kept as a voided revision.");
}
export async function voidPurchaseAction(id: string, reason: string) {
  return runAction(["purchases.correct"], (ctx) => voidPurchase(ctx, id, reason), "Purchase voided and reversed.");
}
export async function purchaseReturnAction(input: Parameters<typeof postPurchaseReturn>[1]) {
  return runAction(["purchases.return"], (ctx) => postPurchaseReturn(ctx, input), "Purchase return posted.");
}
