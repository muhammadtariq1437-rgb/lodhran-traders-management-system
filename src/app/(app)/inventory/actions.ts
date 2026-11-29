"use server";
import { runAction } from "@/server/action-helpers";
import { postAdjustment, reconcileException, type adjustmentSchema } from "@/server/inventory/stock";
import type { z } from "zod";

export async function adjustmentAction(input: z.input<typeof adjustmentSchema>) {
  return runAction(["inventory.adjust"], (ctx) => postAdjustment(ctx, input), "Adjustment posted.");
}
export async function reconcileAction(exceptionId: string, batchId: string | null, notes: string, date: string) {
  return runAction(["inventory.reconcile"], (ctx) => reconcileException(ctx, { exceptionId, batchId, notes, date }), "Exception reconciled.");
}
