import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { m, round2 } from "@/lib/money";
import { todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { assertCanWithdraw, getMoneyAccount, postJournal, reverseJournal } from "../accounting/ledger";

export const expenseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  categoryId: z.string().uuid("Select a category"),
  description: z.string().trim().min(2, "Description is required").max(300),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  moneyAccountId: z.string().uuid("Select the paying account"),
  method: z.string().min(1).default("cash"),
  payee: z.string().max(120).optional().nullable(),
  narration: z.string().max(500).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  attachmentId: z.string().uuid().optional().nullable(),
});

export async function createExpenseTx(tx: Tx, ctx: Ctx, input: z.input<typeof expenseSchema>, opts: { purchaseId?: string; correctsId?: string; correctionReason?: string; isDemo?: boolean } = {}) {
  const data = expenseSchema.parse(input);
  const settings = await getSettings(tx, ctx.organizationId);
  const cat = await tx.query.expenseCategories.findFirst({ where: and(eq(schema.expenseCategories.id, data.categoryId), eq(schema.expenseCategories.organizationId, ctx.organizationId)) });
  if (!cat) throw new NotFoundError("Expense category not found.");
  const acc = await getMoneyAccount(tx, ctx.organizationId, data.moneyAccountId);
  const amount = round2(data.amount);
  await assertCanWithdraw(tx, ctx.organizationId, acc.id, amount);
  const number = await nextNumber(tx, ctx.organizationId, "expense", settings.documents.prefixes.expense, settings.documents.numberPadding);
  const [exp] = await tx.insert(schema.expenses).values({
    organizationId: ctx.organizationId, branchId: ctx.branchId, number, date: data.date, categoryId: cat.id, description: data.description,
    amount: m(amount), moneyAccountId: acc.id, method: data.method, payee: data.payee, narration: data.narration, notes: data.notes,
    attachmentId: data.attachmentId ?? null, purchaseId: opts.purchaseId ?? null, correctsId: opts.correctsId ?? null,
    correctionReason: opts.correctionReason ?? null, isDemo: !!opts.isDemo, createdBy: ctx.userId,
  }).returning();
  const je = await postJournal(tx, ctx, {
    date: data.date, sourceType: "expense", sourceId: exp.id, memo: `${number} ${cat.name}: ${data.description}`,
    lines: [{ accountId: cat.ledgerAccountId, debit: amount }, { accountId: acc.ledgerAccountId, credit: amount, moneyAccountId: acc.id }],
  });
  await tx.update(schema.expenses).set({ journalEntryId: je }).where(eq(schema.expenses.id, exp.id));
  await audit(tx, ctx, { action: "expense_posted", entity: "expense", entityId: exp.id, reference: number, newValues: { amount: m(amount), category: cat.name } });
  return { id: exp.id, number };
}

export async function createExpense(ctx: Ctx, input: z.input<typeof expenseSchema>, opts: { isDemo?: boolean } = {}) {
  requirePerm(ctx, "expenses.manage");
  return db.transaction((tx) => createExpenseTx(tx, ctx, input, opts));
}

export async function voidExpense(ctx: Ctx, id: string, reason: string, txArg?: Tx) {
  requirePerm(ctx, "expenses.manage");
  if (!reason || reason.trim().length < 3) throw new AppError("A reason is required.");
  const run = async (tx: Tx) => {
    await tx.execute(sql`select id from expenses where id = ${id} and organization_id = ${ctx.organizationId} for update`);
    const e = await tx.query.expenses.findFirst({ where: and(eq(schema.expenses.id, id), eq(schema.expenses.organizationId, ctx.organizationId)) });
    if (!e) throw new NotFoundError();
    if (e.status !== "posted") throw new AppError(`Expense is already ${e.status}.`);
    if (e.purchaseId) throw new AppError("This freight expense belongs to a purchase. Correct the purchase instead.");
    const date = todayPK() > e.date ? todayPK() : e.date;
    await reverseJournal(tx, ctx, e.journalEntryId, date, `Void ${e.number}: ${reason}`);
    await tx.update(schema.expenses).set({ status: "voided", correctionReason: reason }).where(eq(schema.expenses.id, id));
    await tx.insert(schema.documentRevisions).values({ organizationId: ctx.organizationId, documentType: "expense", originalId: id, action: "void", reason, impact: { amount: e.amount }, createdBy: ctx.userId });
    await audit(tx, ctx, { action: "expense_voided", entity: "expense", entityId: id, reference: e.number, reason, oldValues: { status: "posted", amount: e.amount } });
    return { id };
  };
  return txArg ? run(txArg) : db.transaction(run);
}

export async function correctExpense(ctx: Ctx, id: string, reason: string, input: z.input<typeof expenseSchema>) {
  requirePerm(ctx, "expenses.manage");
  return db.transaction(async (tx) => {
    await voidExpense(ctx, id, reason, tx);
    const res = await createExpenseTx(tx, ctx, input, { correctsId: id, correctionReason: reason });
    await tx.update(schema.expenses).set({ status: "corrected" }).where(eq(schema.expenses.id, id));
    await tx.update(schema.documentRevisions).set({ action: "correct", replacementId: res.id }).where(and(eq(schema.documentRevisions.originalId, id), eq(schema.documentRevisions.documentType, "expense")));
    return res;
  });
}
