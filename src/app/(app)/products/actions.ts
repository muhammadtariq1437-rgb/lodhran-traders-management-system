"use server";
import { runAction, formToObject } from "@/server/action-helpers";
import { createProduct, postOpeningStock, saveVariant, updateProduct, type variantSchema } from "@/server/master/products";
import type { z } from "zod";

export async function createProductAction(fd: FormData) {
  return runAction(["products.manage"], async (ctx) => { const p = await createProduct(ctx, formToObject(fd) as never); return { id: p.id }; }, "Medicine created. Add a variant with units and prices to make it sellable.");
}
export async function updateProductAction(id: string, fd: FormData) {
  return runAction(["products.manage"], async (ctx) => { await updateProduct(ctx, id, formToObject(fd) as never); return { id }; }, "Medicine updated.");
}
export async function saveVariantAction(productId: string, variantId: string | null, input: z.input<typeof variantSchema>) {
  return runAction(["products.manage"], (ctx) => saveVariant(ctx, productId, variantId, input), "Variant saved.");
}
export async function openingStockAction(fd: FormData) {
  return runAction(["inventory.adjust"], async (ctx) => { const b = await postOpeningStock(ctx, formToObject(fd) as never); return { id: b.id }; }, "Opening stock recorded.");
}

export async function quickMedicineAction(input: Parameters<typeof import("@/server/master/products").quickSetupMedicine>[1]) {
  const { quickSetupMedicine } = await import("@/server/master/products");
  return runAction(["products.manage"], (ctx) => quickSetupMedicine(ctx, input), "Medicine saved. It is ready to sell.");
}
