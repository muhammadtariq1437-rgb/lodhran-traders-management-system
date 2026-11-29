import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { NotFoundError } from "@/lib/errors";
import { D, m } from "@/lib/money";

const LABEL: Record<string, string> = { sale: "Sale", payment: "Payment", expense: "Expense", transfer: "Transfer", equity: "Capital / drawing", opening_balance: "Opening balance", purchase: "Purchase (freight)", sale_return: "Sales return" };

/** Cash book / bank history for one money account, built from its ledger account. */
export async function cashBook(organizationId: string, moneyAccountId: string, from: string, to: string) {
  const acc = await db.query.moneyAccounts.findFirst({ where: and(eq(schema.moneyAccounts.id, moneyAccountId), eq(schema.moneyAccounts.organizationId, organizationId)) });
  if (!acc) throw new NotFoundError();
  const [{ opening }] = await db.execute<{ opening: string }>(sql`select coalesce(sum(jl.debit-jl.credit),0) opening from journal_lines jl join journal_entries je on je.id=jl.entry_id where jl.account_id=${acc.ledgerAccountId} and je.date < ${from}`);
  const rows = await db.execute<{ date: string; number: string; source_type: string; source_id: string | null; memo: string | null; debit: string; credit: string; ref: string | null }>(sql`
    select je.date::text, je.number, je.source_type, je.source_id, je.memo, jl.debit, jl.credit,
      coalesce(p.number, e.number, t.number, q.number) ref
    from journal_lines jl join journal_entries je on je.id=jl.entry_id
    left join payments p on p.id=je.source_id and je.source_type like 'payment%'
    left join expenses e on e.id=je.source_id and je.source_type like 'expense%'
    left join transfers t on t.id=je.source_id and je.source_type like 'transfer%'
    left join equity_transactions q on q.id=je.source_id and je.source_type like 'equity%'
    where jl.account_id=${acc.ledgerAccountId} and je.date between ${from} and ${to} order by je.date, je.created_at, je.number`);
  let bal = D(opening), tin = D(0), tout = D(0);
  const lines = rows.map((r) => {
    bal = bal.plus(r.debit).minus(r.credit); tin = tin.plus(r.debit); tout = tout.plus(r.credit);
    const base = r.source_type.replace(/_reversal$/, "");
    const href = r.source_id ? ({ payment: `/payments/${r.source_id}`, expense: `/expenses/${r.source_id}`, purchase: `/purchases/${r.source_id}` } as Record<string, string>)[base] ?? null : null;
    return { date: r.date, reference: r.ref ?? r.number, type: (LABEL[base] ?? base.replace(/_/g, " ")) + (r.source_type.endsWith("_reversal") ? " (reversed)" : ""), narration: r.memo ?? "", inflow: m(r.debit), outflow: m(r.credit), balance: m(bal), href };
  });
  return { account: acc, opening: m(opening), closing: m(bal), totalIn: m(tin), totalOut: m(tout), lines };
}
