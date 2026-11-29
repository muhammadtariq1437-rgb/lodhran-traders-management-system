import { and, eq, sql, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { schema } from "@/db";
import { AppError } from "@/lib/errors";
import { D, m, round2, sum, type Num } from "@/lib/money";
import type { Ctx } from "../core/context";
import { nextNumber } from "../core/numbering";
import { getSettings } from "../core/settings";

/** System accounts. Codes are seeded per organization by setupOrganization(). */
export const SYSTEM_ACCOUNTS = {
  AR: { code: "1100", name: "Accounts Receivable (Customers)", type: "asset" },
  INVENTORY: { code: "1200", name: "Inventory — Poultry Medicines", type: "asset" },
  SUPPLIER_ADVANCES: { code: "1300", name: "Supplier Advances (reclassified from AP debit balances)", type: "asset" },
  AP: { code: "2000", name: "Accounts Payable (Suppliers)", type: "liability" },
  TAX_PAYABLE: { code: "2100", name: "Sales Tax Payable", type: "liability" },
  CUSTOMER_ADVANCES: { code: "2200", name: "Customer Advances (reclassified from AR credit balances)", type: "liability" },
  CAPITAL: { code: "3000", name: "Owner Capital", type: "equity" },
  DRAWINGS: { code: "3100", name: "Owner Drawings", type: "equity" },
  OPENING_EQUITY: { code: "3900", name: "Opening Balance Equity", type: "equity" },
  SALES: { code: "4000", name: "Sales Revenue", type: "income" },
  SALES_DISCOUNTS: { code: "4050", name: "Sales Discounts", type: "income" },
  SALES_RETURNS: { code: "4100", name: "Sales Returns", type: "income" },
  INVENTORY_GAIN: { code: "4800", name: "Inventory Adjustment Gains", type: "income" },
  OTHER_INCOME: { code: "4900", name: "Other Income", type: "income" },
  COGS: { code: "5000", name: "Cost of Goods Sold", type: "expense" },
  INVENTORY_LOSS: { code: "5100", name: "Inventory Losses (damage, expiry, write-off)", type: "expense" },
  CASH_ADJUSTMENT: { code: "6990", name: "Cash Shortage / Adjustments", type: "expense" },
} as const;
export type SystemKey = keyof typeof SYSTEM_ACCOUNTS;

const keyCache = new Map<string, string>();

export async function accountId(tx: DbOrTx, organizationId: string, key: SystemKey): Promise<string> {
  const ck = `${organizationId}:${key}`;
  const hit = keyCache.get(ck);
  if (hit) return hit;
  const row = await tx.query.ledgerAccounts.findFirst({
    where: and(eq(schema.ledgerAccounts.organizationId, organizationId), eq(schema.ledgerAccounts.systemKey, key)),
  });
  if (!row) throw new AppError(`Ledger account ${key} is not configured.`);
  keyCache.set(ck, row.id);
  return row.id;
}
export function clearAccountCache() { keyCache.clear(); }

export type JournalLineInput = {
  key?: SystemKey;
  accountId?: string;
  debit?: Num;
  credit?: Num;
  partyType?: "customer" | "supplier";
  partyId?: string;
  moneyAccountId?: string;
  memo?: string;
};

/**
 * The single entry point for posting to the general ledger. Validates that the entry balances to the paisa,
 * drops zero lines, and writes it atomically within the caller's transaction. A deferred DB trigger
 * re-verifies balance at commit time.
 */
export async function postJournal(tx: DbOrTx, ctx: Ctx, input: {
  date: string; sourceType: string; sourceId?: string | null; memo?: string; reversalOfId?: string; lines: JournalLineInput[];
}): Promise<string | null> {
  // Each line is normalised to a single non-negative side (a negative debit becomes a credit, etc.).
  const lines = input.lines
    .map((l) => {
      const net = round2(l.debit).minus(round2(l.credit));
      return { ...l, debit: net.gt(0) ? net : D(0), credit: net.lt(0) ? net.neg() : D(0) };
    })
    .filter((l) => !l.debit.isZero() || !l.credit.isZero());
  if (lines.length === 0) return null;
  const dr = sum(lines.map((l) => l.debit));
  const cr = sum(lines.map((l) => l.credit));
  if (!dr.eq(cr)) throw new AppError(`Journal does not balance (Dr ${m(dr)} / Cr ${m(cr)}).`, "UNBALANCED");

  const settings = await getSettings(tx, ctx.organizationId);
  const number = await nextNumber(tx, ctx.organizationId, "journal", settings.documents.prefixes.journal, 6);
  const [entry] = await tx.insert(schema.journalEntries).values({
    organizationId: ctx.organizationId, branchId: ctx.branchId, number, date: input.date, sourceType: input.sourceType,
    sourceId: input.sourceId ?? null, memo: input.memo, reversalOfId: input.reversalOfId ?? null, createdBy: ctx.userId,
  }).returning({ id: schema.journalEntries.id });

  const rows = [];
  for (const l of lines) {
    const acc = l.accountId ?? (l.key ? await accountId(tx, ctx.organizationId, l.key) : null);
    if (!acc) throw new AppError("Journal line has no account.");
    rows.push({
      entryId: entry.id, organizationId: ctx.organizationId, accountId: acc, debit: m(l.debit), credit: m(l.credit),
      partyType: l.partyType ?? null, partyId: l.partyId ?? null, moneyAccountId: l.moneyAccountId ?? null, memo: l.memo ?? null,
    });
  }
  await tx.insert(schema.journalLines).values(rows);
  return entry.id;
}

/** Post an exact mirror of an entry (debits ↔ credits) and mark the original reversed. */
export async function reverseJournal(tx: DbOrTx, ctx: Ctx, entryId: string | null | undefined, date: string, memo: string) {
  if (!entryId) return null;
  const entry = await tx.query.journalEntries.findFirst({ where: eq(schema.journalEntries.id, entryId) });
  if (!entry) return null;
  if (entry.isReversed) throw new AppError("Journal entry already reversed.");
  const lines = await tx.select().from(schema.journalLines).where(eq(schema.journalLines.entryId, entryId));
  const id = await postJournal(tx, ctx, {
    date, sourceType: `${entry.sourceType}_reversal`, sourceId: entry.sourceId, memo, reversalOfId: entry.id,
    lines: lines.map((l) => ({
      accountId: l.accountId, debit: l.credit, credit: l.debit, partyType: (l.partyType ?? undefined) as "customer" | "supplier" | undefined,
      partyId: l.partyId ?? undefined, moneyAccountId: l.moneyAccountId ?? undefined, memo: l.memo ?? undefined,
    })),
  });
  await tx.update(schema.journalEntries).set({ isReversed: true }).where(eq(schema.journalEntries.id, entryId));
  return id;
}

/** Customer balance (positive = receivable, negative = advance) from the AR subledger. */
export async function customerBalance(tx: DbOrTx, organizationId: string, customerId: string, asOf?: string, exclusive = false) {
  const ar = await accountId(tx, organizationId, "AR");
  const dateCond = asOf ? (exclusive ? sql`and je.date < ${asOf}` : sql`and je.date <= ${asOf}`) : sql``;
  const rows = await tx.execute<{ bal: string }>(sql`
    select coalesce(sum(jl.debit - jl.credit), 0) as bal from journal_lines jl
    join journal_entries je on je.id = jl.entry_id
    where jl.account_id = ${ar} and jl.party_type = 'customer' and jl.party_id = ${customerId} ${dateCond}`);
  return D(rows[0].bal);
}

/** Supplier balance (positive = payable, negative = advance paid) from the AP subledger. */
export async function supplierBalance(tx: DbOrTx, organizationId: string, supplierId: string, asOf?: string, exclusive = false) {
  const ap = await accountId(tx, organizationId, "AP");
  const dateCond = asOf ? (exclusive ? sql`and je.date < ${asOf}` : sql`and je.date <= ${asOf}`) : sql``;
  const rows = await tx.execute<{ bal: string }>(sql`
    select coalesce(sum(jl.credit - jl.debit), 0) as bal from journal_lines jl
    join journal_entries je on je.id = jl.entry_id
    where jl.account_id = ${ap} and jl.party_type = 'supplier' and jl.party_id = ${supplierId} ${dateCond}`);
  return D(rows[0].bal);
}

export async function moneyAccountBalance(tx: DbOrTx, moneyAccountId: string, asOf?: string) {
  const acc = await tx.query.moneyAccounts.findFirst({ where: eq(schema.moneyAccounts.id, moneyAccountId) });
  if (!acc) throw new AppError("Account not found.");
  const dateCond = asOf ? sql`and je.date <= ${asOf}` : sql``;
  const rows = await tx.execute<{ bal: string }>(sql`
    select coalesce(sum(jl.debit - jl.credit), 0) as bal from journal_lines jl
    join journal_entries je on je.id = jl.entry_id where jl.account_id = ${acc.ledgerAccountId} ${dateCond}`);
  return D(rows[0].bal);
}

/** Lock a money account row and verify an outflow does not overdraw it (unless the account allows it). */
export async function assertCanWithdraw(tx: DbOrTx, organizationId: string, moneyAccountId: string, amount: Num) {
  const rows = await tx.execute<{ id: string; allow_negative: boolean; name: string; status: string; organization_id: string }>(
    sql`select id, allow_negative, name, status, organization_id from money_accounts where id = ${moneyAccountId} for update`);
  const acc = rows[0];
  if (!acc || acc.organization_id !== organizationId) throw new AppError("Cash/bank account not found.");
  if (acc.status !== "active") throw new AppError(`Account "${acc.name}" is inactive.`);
  const settings = await getSettings(tx, organizationId);
  if (acc.allow_negative || settings.inventory.allowNegativeCash) return;
  const bal = await moneyAccountBalance(tx, moneyAccountId);
  if (bal.minus(D(amount)).lt(0)) {
    throw new AppError(`Insufficient balance in "${acc.name}" (available Rs ${m(bal)}). Record opening cash, a transfer or capital first.`, "INSUFFICIENT_FUNDS");
  }
}

export async function getMoneyAccount(tx: DbOrTx, organizationId: string, id: string) {
  const acc = await tx.query.moneyAccounts.findFirst({ where: and(eq(schema.moneyAccounts.id, id), eq(schema.moneyAccounts.organizationId, organizationId)) });
  if (!acc) throw new AppError("Cash/bank account not found.");
  if (acc.status !== "active") throw new AppError(`Account "${acc.name}" is inactive.`);
  return acc;
}

/** Trial balance totals per account; used by reconciliation checks and tests. */
export async function trialBalance(tx: DbOrTx, organizationId: string, from?: string, to?: string) {
  const f = from ? sql`and je.date >= ${from}` : sql``;
  const t = to ? sql`and je.date <= ${to}` : sql``;
  return tx.execute<{ id: string; code: string; name: string; type: string; system_key: string | null; debit: string; credit: string }>(sql`
    select la.id, la.code, la.name, la.type, la.system_key,
      coalesce(sum(jl.debit),0) as debit, coalesce(sum(jl.credit),0) as credit
    from ledger_accounts la
    left join journal_lines jl on jl.account_id = la.id
      and exists (select 1 from journal_entries je where je.id = jl.entry_id ${f} ${t})
    where la.organization_id = ${organizationId}
    group by la.id order by la.code`);
}

export async function accountBalanceByKey(tx: DbOrTx, organizationId: string, key: SystemKey, from?: string, to?: string) {
  const id = await accountId(tx, organizationId, key);
  const f = from ? sql`and je.date >= ${from}` : sql``;
  const t = to ? sql`and je.date <= ${to}` : sql``;
  const rows = await tx.execute<{ d: string; c: string }>(sql`
    select coalesce(sum(jl.debit),0) d, coalesce(sum(jl.credit),0) c from journal_lines jl
    join journal_entries je on je.id = jl.entry_id where jl.account_id = ${id} ${f} ${t}`);
  return { debit: D(rows[0].d), credit: D(rows[0].c), net: D(rows[0].d).minus(D(rows[0].c)) };
}

export async function ledgerIdsByType(tx: DbOrTx, organizationId: string, types: string[]) {
  const rows = await tx.select({ id: schema.ledgerAccounts.id }).from(schema.ledgerAccounts)
    .where(and(eq(schema.ledgerAccounts.organizationId, organizationId), inArray(schema.ledgerAccounts.type, types)));
  return rows.map((r) => r.id);
}
