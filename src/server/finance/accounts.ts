import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { D, m, round2 } from "@/lib/money";
import { todayPK } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";
import { assertCanWithdraw, getMoneyAccount, postJournal, reverseJournal } from "../accounting/ledger";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const moneyAccountSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["cash", "petty_cash", "bank", "wallet"]),
  bankName: z.string().max(80).optional().nullable(),
  maskedIdentifier: z.string().max(30).optional().nullable()
    .refine((v) => !v || !/\d{5,}/.test(v), "Store only a masked identifier, e.g. ****1234 (never a full account number)"),
  openingBalance: z.coerce.number().default(0),
  openingDate: dateStr.optional(),
  allowNegative: z.boolean().default(false),
  notes: z.string().max(500).optional().nullable(),
});

const PARENT_CODE: Record<string, number> = { cash: 1000, petty_cash: 1020, bank: 1040, wallet: 1060 };

export async function createMoneyAccountTx(tx: Tx, ctx: Ctx, input: z.input<typeof moneyAccountSchema>, opts: { isDefaultCash?: boolean } = {}) {
  const data = moneyAccountSchema.parse(input);
  const base = PARENT_CODE[data.type];
  const [{ n }] = await tx.execute<{ n: number }>(sql`select count(*)::int n from ledger_accounts where organization_id=${ctx.organizationId} and code::int between ${base} and ${base + 19}`);
  if (n >= 20) throw new AppError("Too many accounts of this type.");
  const [la] = await tx.insert(schema.ledgerAccounts).values({ organizationId: ctx.organizationId, code: String(base + n + 1), name: data.name, type: "asset" }).returning();
  const [acc] = await tx.insert(schema.moneyAccounts).values({
    organizationId: ctx.organizationId, branchId: ctx.branchId, name: data.name, type: data.type, bankName: data.bankName, maskedIdentifier: data.maskedIdentifier,
    ledgerAccountId: la.id, allowNegative: data.allowNegative, notes: data.notes, isDefaultCash: !!opts.isDefaultCash,
  }).returning();
  if (data.openingBalance !== 0) {
    await postOpeningBalanceTx(tx, ctx, { entityType: "money_account", entityId: acc.id, amount: data.openingBalance, date: data.openingDate ?? todayPK() });
  }
  await audit(tx, ctx, { action: "account_created", entity: "money_account", entityId: acc.id, newValues: { ...data } });
  return acc;
}

export async function createMoneyAccount(ctx: Ctx, input: z.input<typeof moneyAccountSchema>) {
  requirePerm(ctx, "accounts.manage");
  return db.transaction((tx) => createMoneyAccountTx(tx, ctx, input));
}

// ───────────────────────── Opening balances ─────────────────────────
/**
 * Opening balances post against Opening Balance Equity — never against current revenue or expense.
 *  customer: +amount = receivable (Dr AR), −amount = advance (Cr AR)
 *  supplier: +amount = payable (Cr AP), −amount = advance paid (Dr AP)
 *  money_account: +amount = balance on hand (Dr cash/bank)
 */
export async function postOpeningBalanceTx(tx: Tx, ctx: Ctx, o: { entityType: "customer" | "supplier" | "money_account"; entityId: string; amount: number | string; date: string; notes?: string }) {
  const amount = round2(o.amount);
  if (amount.isZero()) return null;
  const existing = await tx.query.openingBalances.findFirst({ where: and(eq(schema.openingBalances.entityType, o.entityType), eq(schema.openingBalances.entityId, o.entityId), eq(schema.openingBalances.status, "posted")) });
  if (existing) throw new AppError("An opening balance is already posted for this record. Void it before entering a new one.");
  const [ob] = await tx.insert(schema.openingBalances).values({
    organizationId: ctx.organizationId, entityType: o.entityType, entityId: o.entityId, date: o.date, amount: m(amount),
    direction: o.entityType === "customer" ? (amount.gt(0) ? "receivable" : "advance") : o.entityType === "supplier" ? (amount.gt(0) ? "payable" : "advance") : "balance",
    notes: o.notes, createdBy: ctx.userId,
  }).returning();
  let lines: Parameters<typeof postJournal>[2]["lines"];
  if (o.entityType === "customer") {
    lines = [{ key: "AR", debit: amount, partyType: "customer", partyId: o.entityId, memo: "Opening balance" }, { key: "OPENING_EQUITY", credit: amount }];
  } else if (o.entityType === "supplier") {
    lines = [{ key: "OPENING_EQUITY", debit: amount }, { key: "AP", credit: amount, partyType: "supplier", partyId: o.entityId, memo: "Opening balance" }];
  } else {
    const acc = await tx.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.id, o.entityId) });
    if (!acc) throw new NotFoundError();
    lines = [{ accountId: acc.ledgerAccountId, debit: amount, moneyAccountId: acc.id, memo: "Opening balance" }, { key: "OPENING_EQUITY", credit: amount }];
  }
  const je = await postJournal(tx, ctx, { date: o.date, sourceType: "opening_balance", sourceId: ob.id, memo: `Opening balance (${o.entityType})`, lines });
  await tx.update(schema.openingBalances).set({ journalEntryId: je }).where(eq(schema.openingBalances.id, ob.id));
  await audit(tx, ctx, { action: "opening_balance_posted", entity: o.entityType, entityId: o.entityId, newValues: { amount: m(amount), date: o.date } });
  return ob.id;
}

export async function voidOpeningBalance(ctx: Ctx, openingId: string, reason: string) {
  requirePerm(ctx, "accounts.manage");
  return db.transaction(async (tx) => {
    const ob = await tx.query.openingBalances.findFirst({ where: and(eq(schema.openingBalances.id, openingId), eq(schema.openingBalances.organizationId, ctx.organizationId)) });
    if (!ob || ob.status !== "posted") throw new NotFoundError();
    await reverseJournal(tx, ctx, ob.journalEntryId, ob.date, `Void opening balance: ${reason}`);
    await tx.update(schema.openingBalances).set({ status: "voided" }).where(eq(schema.openingBalances.id, ob.id));
    await audit(tx, ctx, { action: "opening_balance_voided", entity: ob.entityType, entityId: ob.entityId, reason, oldValues: { amount: ob.amount } });
  });
}

// ───────────────────────── Transfers ─────────────────────────
export const transferSchema = z.object({
  date: dateStr,
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid(),
  amount: z.coerce.number().positive(),
  reference: z.string().max(100).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

/** Transfers move money between own accounts; they are never revenue or expense. */
export async function postTransfer(ctx: Ctx, input: z.input<typeof transferSchema>) {
  requirePerm(ctx, "accounts.manage");
  const data = transferSchema.parse(input);
  if (data.fromAccountId === data.toAccountId) throw new AppError("Choose two different accounts.");
  return db.transaction(async (tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    const from = await getMoneyAccount(tx, ctx.organizationId, data.fromAccountId);
    const to = await getMoneyAccount(tx, ctx.organizationId, data.toAccountId);
    const amount = round2(data.amount);
    await assertCanWithdraw(tx, ctx.organizationId, from.id, amount);
    const number = await nextNumber(tx, ctx.organizationId, "transfer", settings.documents.prefixes.transfer, settings.documents.numberPadding);
    const [t] = await tx.insert(schema.transfers).values({ organizationId: ctx.organizationId, branchId: ctx.branchId, number, date: data.date, fromAccountId: from.id, toAccountId: to.id, amount: m(amount), reference: data.reference, notes: data.notes, createdBy: ctx.userId }).returning();
    const je = await postJournal(tx, ctx, {
      date: data.date, sourceType: "transfer", sourceId: t.id, memo: `${number} ${from.name} → ${to.name}`,
      lines: [{ accountId: to.ledgerAccountId, debit: amount, moneyAccountId: to.id }, { accountId: from.ledgerAccountId, credit: amount, moneyAccountId: from.id }],
    });
    await tx.update(schema.transfers).set({ journalEntryId: je }).where(eq(schema.transfers.id, t.id));
    await audit(tx, ctx, { action: "transfer_posted", entity: "transfer", entityId: t.id, reference: number, newValues: { amount: m(amount), from: from.name, to: to.name } });
    return { id: t.id, number };
  });
}

// ───────────────────────── Owner capital / drawings / authorized cash adjustments ─────────────────────────
export const equitySchema = z.object({
  type: z.enum(["capital", "drawing", "adjustment_in", "adjustment_out"]),
  date: dateStr,
  moneyAccountId: z.string().uuid(),
  amount: z.coerce.number().positive(),
  reason: z.string().max(300).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

export async function postEquity(ctx: Ctx, input: z.input<typeof equitySchema>, txArg?: Tx) {
  requirePerm(ctx, "accounts.manage");
  const data = equitySchema.parse(input);
  if (data.type.startsWith("adjustment") && (!data.reason || data.reason.trim().length < 3)) throw new AppError("A reason is required for cash adjustments.");
  const run = async (tx: Tx) => {
    const settings = await getSettings(tx, ctx.organizationId);
    const acc = await getMoneyAccount(tx, ctx.organizationId, data.moneyAccountId);
    const amount = round2(data.amount);
    const outflow = data.type === "drawing" || data.type === "adjustment_out";
    if (outflow) await assertCanWithdraw(tx, ctx.organizationId, acc.id, amount);
    const number = await nextNumber(tx, ctx.organizationId, "equity", settings.documents.prefixes.equity, settings.documents.numberPadding);
    const [e] = await tx.insert(schema.equityTransactions).values({ organizationId: ctx.organizationId, branchId: ctx.branchId, number, type: data.type, date: data.date, moneyAccountId: acc.id, amount: m(amount), reason: data.reason, notes: data.notes, createdBy: ctx.userId }).returning();
    const counter = { capital: "CAPITAL", drawing: "DRAWINGS", adjustment_in: "OTHER_INCOME", adjustment_out: "CASH_ADJUSTMENT" } as const;
    const cash = { accountId: acc.ledgerAccountId, moneyAccountId: acc.id };
    const je = await postJournal(tx, ctx, {
      date: data.date, sourceType: "equity", sourceId: e.id, memo: `${number} ${data.type.replace("_", " ")} ${data.reason ?? ""}`.trim(),
      lines: outflow
        ? [{ key: counter[data.type], debit: amount }, { ...cash, credit: amount }]
        : [{ ...cash, debit: amount }, { key: counter[data.type], credit: amount }],
    });
    await tx.update(schema.equityTransactions).set({ journalEntryId: je }).where(eq(schema.equityTransactions.id, e.id));
    await audit(tx, ctx, { action: `equity_${data.type}`, entity: "equity_transaction", entityId: e.id, reference: number, reason: data.reason, newValues: { amount: m(amount), account: acc.name } });
    return { id: e.id, number };
  };
  return txArg ? run(txArg) : db.transaction(run);
}

export { D };
