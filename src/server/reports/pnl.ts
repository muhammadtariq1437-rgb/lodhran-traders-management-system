import { sql } from "drizzle-orm";
import { db } from "@/db";
import { D, m } from "@/lib/money";
import { addDays, daysBetween } from "@/lib/dates";
import { type Ctx, requirePerm } from "../core/context";

type Row = { system_key: string | null; type: string; name: string; id: string; debit: string; credit: string };

async function accountTotals(organizationId: string, from: string, to: string) {
  return db.execute<Row>(sql`
    select la.id, la.system_key, la.type, la.name, coalesce(sum(jl.debit),0) debit, coalesce(sum(jl.credit),0) credit
    from ledger_accounts la
    join journal_lines jl on jl.account_id = la.id
    join journal_entries je on je.id = jl.entry_id
    where la.organization_id = ${organizationId} and la.type in ('income','expense') and je.date between ${from} and ${to}
    group by la.id`);
}

/**
 * Profit & loss straight from the general ledger (so it always agrees with the journal):
 *  Net sales = gross sales − discounts − returns (tax is a liability and never included).
 *  Gross profit = net sales − actual COGS (manually selected batch costs).
 *  Net profit = gross profit − operating expenses − net inventory losses + other income − other expenses.
 */
export async function profitAndLoss(ctx: Ctx, from: string, to: string) {
  requirePerm(ctx, "profit.view");
  const rows = await accountTotals(ctx.organizationId, from, to);
  const byKey = (k: string) => rows.find((r) => r.system_key === k);
  const credNet = (k: string) => { const r = byKey(k); return r ? D(r.credit).minus(r.debit) : D(0); };
  const debNet = (k: string) => { const r = byKey(k); return r ? D(r.debit).minus(r.credit) : D(0); };
  const grossSales = credNet("SALES");
  const discounts = debNet("SALES_DISCOUNTS");
  const returns = debNet("SALES_RETURNS");
  const netSales = grossSales.minus(discounts).minus(returns);
  const cogs = debNet("COGS");
  const grossProfit = netSales.minus(cogs);
  const inventoryLosses = debNet("INVENTORY_LOSS").minus(credNet("INVENTORY_GAIN"));
  const otherIncome = credNet("OTHER_INCOME");
  const otherExpenses = debNet("CASH_ADJUSTMENT");
  const opRows = rows.filter((r) => r.type === "expense" && !r.system_key);
  const expenseBreakdown = opRows.map((r) => ({ account: r.name.replace(/ Expense$| \(expense\)$/, ""), amount: m(D(r.debit).minus(r.credit)) })).filter((x) => !D(x.amount).isZero()).sort((a, b) => D(b.amount).cmp(D(a.amount)));
  const operatingExpenses = opRows.reduce((a, r) => a.plus(D(r.debit).minus(r.credit)), D(0));
  const netProfit = grossProfit.minus(operatingExpenses).minus(inventoryLosses).plus(otherIncome).minus(otherExpenses);
  const pct = (x: ReturnType<typeof D>) => (netSales.isZero() ? null : x.div(netSales).mul(100).toFixed(1));

  const [prov] = await db.execute<{ n: number; exceptions: number }>(sql`
    select (select count(*)::int from sales where organization_id=${ctx.organizationId} and status='posted' and has_provisional_cost and date between ${from} and ${to}) n,
           (select count(*)::int from stock_exceptions where organization_id=${ctx.organizationId} and status='open') exceptions`);
  return {
    from, to,
    grossSales: m(grossSales), discounts: m(discounts), returns: m(returns), netSales: m(netSales), cogs: m(cogs), grossProfit: m(grossProfit),
    grossMargin: pct(grossProfit), operatingExpenses: m(operatingExpenses), expenseBreakdown, inventoryLosses: m(inventoryLosses),
    otherIncome: m(otherIncome), otherExpenses: m(otherExpenses), netProfit: m(netProfit), netMargin: pct(netProfit),
    provisionalSales: prov.n, openStockExceptions: prov.exceptions,
  };
}

/** The same-length period immediately before [from, to], for comparison. */
export function previousPeriod(from: string, to: string) {
  const len = daysBetween(from, to) + 1;
  return { from: addDays(from, -len), to: addDays(from, -1) };
}

export async function monthlyTrend(ctx: Ctx, from: string, to: string) {
  requirePerm(ctx, "profit.view");
  return db.execute<{ month: string; net_sales: string; cogs: string; expenses: string; losses: string; other: string }>(sql`
    select to_char(je.date, 'YYYY-MM') as month,
      coalesce(sum(case when la.system_key='SALES' then jl.credit - jl.debit when la.system_key in ('SALES_DISCOUNTS','SALES_RETURNS') then jl.credit - jl.debit end),0) net_sales,
      coalesce(sum(case when la.system_key='COGS' then jl.debit - jl.credit end),0) cogs,
      coalesce(sum(case when la.type='expense' and la.system_key is null then jl.debit - jl.credit end),0) expenses,
      coalesce(sum(case when la.system_key in ('INVENTORY_LOSS','CASH_ADJUSTMENT') then jl.debit - jl.credit when la.system_key='INVENTORY_GAIN' then jl.debit - jl.credit end),0) losses,
      coalesce(sum(case when la.system_key='OTHER_INCOME' then jl.credit - jl.debit end),0) other
    from journal_lines jl join journal_entries je on je.id=jl.entry_id join ledger_accounts la on la.id=jl.account_id
    where la.organization_id=${ctx.organizationId} and je.date between ${from} and ${to} and la.type in ('income','expense')
    group by 1 order by 1`);
}

/** Product profitability from posted invoices net of returns (actual allocation costs). */
export async function productProfitability(ctx: Ctx, from: string, to: string) {
  requirePerm(ctx, "profit.view");
  return db.execute<{ product: string; variant: string; qty: string; net_sales: string; cogs: string; profit: string; provisional: boolean }>(sql`
    with sold as (
      select sl.variant_id, sum(sl.base_quantity) qty, sum(sl.net - sl.allocated_invoice_discount) net, sum(sl.cogs) cogs, bool_or(sl.cost_provisional) prov
      from sale_lines sl join sales s on s.id=sl.sale_id
      where s.organization_id=${ctx.organizationId} and s.status in ('posted') and s.date between ${from} and ${to} group by sl.variant_id),
    ret as (
      select srl.variant_id, sum(srl.base_quantity) qty, sum(srl.gross - srl.discount) net, sum(srl.cogs) cogs
      from sale_return_lines srl join sale_returns sr on sr.id=srl.return_id
      where sr.organization_id=${ctx.organizationId} and sr.status='posted' and sr.date between ${from} and ${to} group by srl.variant_id)
    select p.name product, v.name variant,
      (coalesce(sold.qty,0)-coalesce(ret.qty,0))::text qty,
      (coalesce(sold.net,0)-coalesce(ret.net,0))::text net_sales,
      (coalesce(sold.cogs,0)-coalesce(ret.cogs,0))::text cogs,
      (coalesce(sold.net,0)-coalesce(ret.net,0)-coalesce(sold.cogs,0)+coalesce(ret.cogs,0))::text profit,
      coalesce(sold.prov,false) provisional
    from sold full join ret on ret.variant_id = sold.variant_id
    join product_variants v on v.id = coalesce(sold.variant_id, ret.variant_id)
    join products p on p.id = v.product_id
    order by 6 desc nulls last`);
}

export async function customerProfitability(ctx: Ctx, from: string, to: string) {
  requirePerm(ctx, "profit.view");
  return db.execute<{ customer: string; code: string; net_sales: string; cogs: string; profit: string }>(sql`
    with s as (
      select s.customer_id, sum(s.total - s.tax) net, sum(s.cogs) cogs from sales s
      where s.organization_id=${ctx.organizationId} and s.status='posted' and s.date between ${from} and ${to} group by 1),
    r as (
      select r.customer_id, sum(r.total - r.tax) net, sum(r.cogs) cogs from sale_returns r
      where r.organization_id=${ctx.organizationId} and r.status='posted' and r.date between ${from} and ${to} group by 1)
    select c.name customer, c.code, (coalesce(s.net,0)-coalesce(r.net,0))::text net_sales, (coalesce(s.cogs,0)-coalesce(r.cogs,0))::text cogs,
      (coalesce(s.net,0)-coalesce(r.net,0)-coalesce(s.cogs,0)+coalesce(r.cogs,0))::text profit
    from s full join r on r.customer_id = s.customer_id join customers c on c.id = coalesce(s.customer_id, r.customer_id)
    order by 5 desc`);
}
