"use server";
import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action-helpers";
import { correctSale, postSale, postSaleReturn, voidSale, type SaleInput } from "@/server/sales/sales";
import { createCustomer } from "@/server/master/parties";

export async function postSaleAction(input: SaleInput) {
  const r = await runAction(["sales.create"], (ctx) => postSale(ctx, input), "Sale posted.");
  if (r.ok) revalidatePath("/");
  return r;
}
export async function correctSaleAction(originalId: string, reason: string, input: SaleInput) {
  return runAction(["sales.correct"], (ctx) => correctSale(ctx, originalId, reason, input), "Invoice corrected. The original is kept as a voided revision.");
}
export async function voidSaleAction(id: string, reason: string) {
  return runAction(["sales.correct"], (ctx) => voidSale(ctx, id, reason), "Invoice voided and fully reversed.");
}
export async function saleReturnAction(input: Parameters<typeof postSaleReturn>[1]) {
  return runAction(["sales.return"], (ctx) => postSaleReturn(ctx, input), "Return posted.");
}
export async function quickCustomerAction(input: { name: string; phone?: string; farmName?: string; city?: string }) {
  return runAction(["customers.manage"], async (ctx) => {
    const c = await createCustomer(ctx, input);
    return { id: c.id, name: c.name, code: c.code };
  }, "Customer created.");
}
