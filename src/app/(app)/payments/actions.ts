"use server";
import { runAction, formToObject } from "@/server/action-helpers";
import { postPayment, voidPayment, type PaymentInput } from "@/server/finance/payments";
import { createMoneyAccount, postEquity, postTransfer } from "@/server/finance/accounts";
import { correctExpense, createExpense, voidExpense } from "@/server/finance/expenses";

export async function postPaymentAction(input: PaymentInput) {
  return runAction([input.kind === "receipt" ? "payments.receive" : "payments.pay"], (ctx) => postPayment(ctx, input), input.kind === "receipt" ? "Receipt recorded." : "Supplier payment recorded.");
}
export async function voidPaymentAction(id: string, reason: string) {
  return runAction(["payments.correct"], (ctx) => voidPayment(ctx, id, reason), "Payment voided and reversed.");
}
export async function createAccountAction(fd: FormData) {
  return runAction(["accounts.manage"], async (ctx) => { const o = formToObject(fd); const a = await createMoneyAccount(ctx, { ...o, allowNegative: !!o.allowNegative } as never); return { id: a.id }; }, "Account created.");
}
export async function transferAction(fd: FormData) {
  return runAction(["accounts.manage"], async (ctx) => postTransfer(ctx, formToObject(fd) as never), "Transfer recorded.");
}
export async function equityAction(fd: FormData) {
  return runAction(["accounts.manage"], async (ctx) => postEquity(ctx, formToObject(fd) as never), "Entry recorded.");
}
export async function createExpenseAction(fd: FormData) {
  return runAction(["expenses.manage"], async (ctx) => createExpense(ctx, formToObject(fd) as never), "Expense recorded.");
}
export async function voidExpenseAction(id: string, reason: string) {
  return runAction(["expenses.manage"], (ctx) => voidExpense(ctx, id, reason), "Expense voided.");
}
export async function correctExpenseAction(id: string, fd: FormData) {
  return runAction(["expenses.manage"], async (ctx) => { const o = formToObject(fd); return correctExpense(ctx, id, String(o.reason ?? ""), o as never); }, "Expense corrected.");
}
