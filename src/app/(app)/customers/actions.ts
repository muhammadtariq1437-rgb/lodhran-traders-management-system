"use server";
import { runAction, formToObject } from "@/server/action-helpers";
import { AppError } from "@/lib/errors";
import { createCustomer, createSupplier, postPartyOpening, updateCustomer, updateSupplier } from "@/server/master/parties";
import { removeCustomerPrice, setCustomerPrice } from "@/server/master/products";

export async function createCustomerAction(fd: FormData) {
  return runAction(["customers.manage"], async (ctx) => { const c = await createCustomer(ctx, formToObject(fd) as never); return { id: c.id }; }, "Customer created.");
}
export async function updateCustomerAction(id: string, fd: FormData) {
  return runAction(["customers.manage"], async (ctx) => { await updateCustomer(ctx, id, formToObject(fd) as never); return { id }; }, "Customer updated.");
}
export async function createSupplierAction(fd: FormData) {
  return runAction(["suppliers.manage"], async (ctx) => { const c = await createSupplier(ctx, formToObject(fd) as never); return { id: c.id }; }, "Supplier created.");
}
export async function updateSupplierAction(id: string, fd: FormData) {
  return runAction(["suppliers.manage"], async (ctx) => { await updateSupplier(ctx, id, formToObject(fd) as never); return { id }; }, "Supplier updated.");
}
export async function openingAction(kind: "customer" | "supplier", id: string, fd: FormData) {
  return runAction([kind === "customer" ? "customers.manage" : "suppliers.manage"], async (ctx) => {
    const o = formToObject(fd);
    const amount = Number(o.amount) * (o.direction === "advance" ? -1 : 1);
    if (!amount) throw new AppError("Enter an amount.");
    await postPartyOpening(ctx, kind, id, amount, String(o.date));
    return { id };
  }, "Opening balance posted against Opening Balance Equity.");
}
export async function setCustomerPriceAction(fd: FormData) {
  return runAction(["products.manage"], async (ctx) => { await setCustomerPrice(ctx, formToObject(fd) as never); return {}; }, "Customer price saved.");
}
export async function removeCustomerPriceAction(id: string) {
  return runAction(["products.manage"], async (ctx) => { await removeCustomerPrice(ctx, id); return {}; }, "Customer price removed.");
}
