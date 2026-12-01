import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { NotFoundError } from "@/lib/errors";
import { D, m, balanceLabel } from "@/lib/money";
import { accountId } from "../accounting/ledger";

const TYPE_LABEL: Record<string, string> = {
  sale: "Bill", payment: "Payment", sale_return: "Sales return", purchase: "Purchase", purchase_return: "Purchase return", opening_balance: "Old balance",
  sale_reversal: "Bill cancelled", payment_reversal: "Payment cancelled", purchase_reversal: "Purchase cancelled", opening_balance_reversal: "Old balance cancelled",
};

export type StatementLine = { date: string; reference: string; type: string; narration: string; debit: string; credit: string; balance: string; href: string | null };

/**
 * Party ledger from the AR/AP subledger. Customer balance = Σ(debit − credit); supplier balance = Σ(credit − debit).
 * Opening balance is everything before `from`, so statements reconcile with the control accounts.
 */
export async function partyStatement(organizationId: string, kind: "customer" | "supplier", partyId: string, from: string, to: string) {
  const party = kind === "customer"
    ? await db.query.customers.findFirst({ where: and(eq(schema.customers.id, partyId), eq(schema.customers.organizationId, organizationId)) })
    : await db.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, partyId), eq(schema.suppliers.organizationId, organizationId)) });
  if (!party) throw new NotFoundError();
  const acc = await accountId(db, organizationId, kind === "customer" ? "AR" : "AP");
  const sign = kind === "customer" ? sql`jl.debit - jl.credit` : sql`jl.credit - jl.debit`;
  const [{ opening }] = await db.execute<{ opening: string }>(sql`
    select coalesce(sum(${sign}),0) opening from journal_lines jl join journal_entries je on je.id=jl.entry_id
    where jl.account_id=${acc} and jl.party_type=${kind} and jl.party_id=${partyId} and je.date < ${from}`);
  const rows = await db.execute<{ date: string; source_type: string; source_id: string | null; memo: string | null; line_memo: string | null; debit: string; credit: string; ref: string | null; narration: string | null; created_at: string }>(sql`
    select je.date::text, je.source_type, je.source_id, je.memo, jl.memo line_memo, jl.debit, jl.credit, je.created_at::text,
      coalesce(s.number, p.number, sr.number, pu.number, pr.number) ref,
      coalesce(s.narration, p.narration, sr.reason, pu.notes, pr.reason) narration
    from journal_lines jl join journal_entries je on je.id=jl.entry_id
    left join sales s on s.id=je.source_id and je.source_type in ('sale','sale_reversal')
    left join payments p on p.id=je.source_id and je.source_type in ('payment','payment_reversal')
    left join sale_returns sr on sr.id=je.source_id and je.source_type in ('sale_return','sale_return_reversal')
    left join purchases pu on pu.id=je.source_id and je.source_type in ('purchase','purchase_reversal')
    left join purchase_returns pr on pr.id=je.source_id and je.source_type in ('purchase_return','purchase_return_reversal')
    where jl.account_id=${acc} and jl.party_type=${kind} and jl.party_id=${partyId} and je.date between ${from} and ${to}
    order by je.date, je.created_at, je.number`);
  let bal = D(opening);
  let tD = D(0), tC = D(0);
  const hrefFor = (t: string, id: string | null) => {
    if (!id) return null;
    if (t.startsWith("sale_return")) return `/sales/returns/${id}`;
    if (t.startsWith("sale")) return `/sales/${id}`;
    if (t.startsWith("payment")) return `/payments/${id}`;
    if (t.startsWith("purchase_return")) return `/purchases/returns/${id}`;
    if (t.startsWith("purchase")) return `/purchases/${id}`;
    return null;
  };
  const lines: StatementLine[] = rows.map((r) => {
    const d = D(r.debit), c = D(r.credit);
    // Present in party terms: for suppliers, a credit (bill) is shown in the Credit column and increases the balance.
    bal = kind === "customer" ? bal.plus(d).minus(c) : bal.plus(c).minus(d);
    tD = tD.plus(d); tC = tC.plus(c);
    return { date: r.date, reference: r.ref ?? "", type: TYPE_LABEL[r.source_type] ?? r.source_type.replace(/_/g, " "), narration: r.narration ?? r.line_memo ?? r.memo ?? "", debit: m(d), credit: m(c), balance: m(bal), href: hrefFor(r.source_type, r.source_id) };
  });
  return {
    party: { name: party.name, code: party.code, phone: party.phone, city: party.city },
    opening: m(opening), closing: m(bal), closingLabel: balanceLabel(bal, kind), totalDebit: m(tD), totalCredit: m(tC), lines,
  };
}
