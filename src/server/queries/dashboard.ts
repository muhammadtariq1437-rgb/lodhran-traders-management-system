import { sql } from "drizzle-orm";
import { db } from "@/db";
import { D, m } from "@/lib/money";
import { addMonths, startOfMonth, todayPK } from "@/lib/dates";
import type { SessionUser } from "../auth";
import { accountId } from "../accounting/ledger";

export async function partyBalanceTotals(organizationId: string) {
  const ar = await accountId(db, organizationId, "AR");
  const ap = await accountId(db, organizationId, "AP");
  const [r] = await db.execute<{ receivable: string; cust_adv: string; payable: string; supp_adv: string; debtors: number; creditors: number }>(sql`
    with c as (select jl.party_id, sum(jl.debit-jl.credit) bal from journal_lines jl where jl.account_id=${ar} and jl.party_type='customer' group by 1),
         s as (select jl.party_id, sum(jl.credit-jl.debit) bal from journal_lines jl where jl.account_id=${ap} and jl.party_type='supplier' group by 1)
    select coalesce((select sum(bal) from c where bal>0),0) receivable, coalesce((select -sum(bal) from c where bal<0),0) cust_adv,
           coalesce((select sum(bal) from s where bal>0),0) payable, coalesce((select -sum(bal) from s where bal<0),0) supp_adv,
           (select count(*)::int from c where bal>0) debtors, (select count(*)::int from s where bal>0) creditors`);
  return r;
}

export async function dashboardData(s: SessionUser, from: string, to: string) {
  const org = s.organizationId;
  const today = todayPK();
  const canCost = s.permissions.has("costs.view");
  const canProfit = s.permissions.has("profit.view");
  const ar = await accountId(db, org, "AR");

  const [todayRow] = await db.execute<{ sales: string; sales_n: number; customers_n: number; coll: string; coll_n: number; purch: string; purch_n: number; dues: string }>(sql`
    select
      coalesce((select sum(total) from sales where organization_id=${org} and status='posted' and date=${today}),0) sales,
      (select count(*)::int from sales where organization_id=${org} and status='posted' and date=${today}) sales_n,
      (select count(distinct customer_id)::int from sales where organization_id=${org} and status='posted' and date=${today}) customers_n,
      coalesce((select sum(amount) from payments where organization_id=${org} and status='posted' and kind='receipt' and date=${today}),0) coll,
      (select count(*)::int from payments where organization_id=${org} and status='posted' and kind='receipt' and date=${today}) coll_n,
      coalesce((select sum(total) from purchases where organization_id=${org} and status='posted' and date=${today}),0) purch,
      (select count(*)::int from purchases where organization_id=${org} and status='posted' and date=${today}) purch_n,
      coalesce((select sum(jl.debit-jl.credit) from journal_lines jl join journal_entries je on je.id=jl.entry_id where jl.account_id=${ar} and je.date=${today}),0) dues`);

  const [period] = await db.execute<{ sales: string; sales_n: number; coll: string; purch: string; expenses: string }>(sql`
    select
      coalesce((select sum(total) from sales where organization_id=${org} and status='posted' and date between ${from} and ${to}),0) sales,
      (select count(*)::int from sales where organization_id=${org} and status='posted' and date between ${from} and ${to}) sales_n,
      coalesce((select sum(amount) from payments where organization_id=${org} and status='posted' and kind='receipt' and date between ${from} and ${to}),0) coll,
      coalesce((select sum(total) from purchases where organization_id=${org} and status='posted' and date between ${from} and ${to}),0) purch,
      coalesce((select sum(amount) from expenses where organization_id=${org} and status='posted' and date between ${from} and ${to}),0) expenses`);

  const balances = await partyBalanceTotals(org);

  const [stock] = await db.execute<{ cost: string; sale_value: string; expired_value: string; quarantined_value: string; sellable_batches: number; provisional: number }>(sql`
    select
      coalesce(sum(case when b.status='active' and b.available_qty>0 then b.available_qty*coalesce(b.unit_cost,0) end),0) cost,
      coalesce(sum(case when b.status='active' and b.available_qty>0 and (b.expiry_date is null or b.expiry_date>=${today}) then b.available_qty*coalesce(b.sale_rate, v.default_sale_rate, 0) end),0) sale_value,
      coalesce(sum(case when b.status='active' and b.available_qty>0 and b.expiry_date<${today} then b.available_qty*coalesce(b.unit_cost,0) end),0) expired_value,
      coalesce(sum(case when b.status='quarantined' and b.available_qty>0 then b.available_qty*coalesce(b.unit_cost,0) end),0) quarantined_value,
      count(*) filter (where b.status='active' and b.available_qty>0 and (b.expiry_date is null or b.expiry_date>=${today}))::int sellable_batches,
      count(*) filter (where b.available_qty>0 and b.unit_cost is null)::int provisional
    from batches b join product_variants v on v.id=b.variant_id where b.organization_id=${org}`);

  const cash = await db.execute<{ id: string; name: string; type: string; balance: string }>(sql`
    select m.id, m.name, m.type, coalesce((select sum(jl.debit-jl.credit) from journal_lines jl where jl.account_id=m.ledger_account_id),0) balance
    from money_accounts m where m.organization_id=${org} and m.status='active' order by m.is_default_cash desc, m.name`);

  // Six-month trend (or the selected range if longer)
  const trendFrom = startOfMonth(addMonths(today, -5)) < from ? startOfMonth(addMonths(today, -5)) : startOfMonth(from);
  const trend = await db.execute<{ month: string; sales: string; purchases: string; collections: string; expenses: string; returns: string }>(sql`
    with months as (select to_char(g, 'YYYY-MM') as month from generate_series(${trendFrom}::date, ${today}::date, interval '1 month') g)
    select months.month,
      coalesce((select sum(total) from sales where organization_id=${org} and status='posted' and to_char(date,'YYYY-MM')=months.month),0) sales,
      coalesce((select sum(total) from purchases where organization_id=${org} and status='posted' and to_char(date,'YYYY-MM')=months.month),0) purchases,
      coalesce((select sum(amount) from payments where organization_id=${org} and status='posted' and kind='receipt' and to_char(date,'YYYY-MM')=months.month),0) collections,
      coalesce((select sum(amount) from expenses where organization_id=${org} and status='posted' and to_char(date,'YYYY-MM')=months.month),0) expenses,
      coalesce((select sum(total) from sale_returns where organization_id=${org} and status='posted' and to_char(date,'YYYY-MM')=months.month),0) returns
    from months order by 1`);

  let profitTrend: { month: string; revenue: string; gross: string; net: string }[] = [];
  let monthProfit: { gross: string; net: string; sales: string } | null = null;
  if (canProfit) {
    const rows = await db.execute<{ month: string; revenue: string; cogs: string; exp: string }>(sql`
      select to_char(je.date,'YYYY-MM') as month,
        coalesce(sum(case when la.system_key in ('SALES','SALES_DISCOUNTS','SALES_RETURNS') then jl.credit-jl.debit end),0) revenue,
        coalesce(sum(case when la.system_key='COGS' then jl.debit-jl.credit end),0) cogs,
        coalesce(sum(case when la.type='expense' and (la.system_key is null or la.system_key in ('INVENTORY_LOSS','CASH_ADJUSTMENT')) then jl.debit-jl.credit
                          when la.system_key in ('INVENTORY_GAIN','OTHER_INCOME') then jl.debit-jl.credit end),0) exp
      from journal_lines jl join journal_entries je on je.id=jl.entry_id join ledger_accounts la on la.id=jl.account_id
      where la.organization_id=${org} and je.date >= ${trendFrom} and la.type in ('income','expense') group by 1 order by 1`);
    profitTrend = trend.map((t) => {
      const r = rows.find((x) => x.month === t.month);
      const rev = D(r?.revenue), gross = rev.minus(D(r?.cogs));
      return { month: t.month, revenue: m(rev), gross: m(gross), net: m(gross.minus(D(r?.exp))) };
    });
    const cur = profitTrend.find((p) => p.month === today.slice(0, 7));
    monthProfit = cur ? { sales: cur.revenue, gross: cur.gross, net: cur.net } : { sales: "0", gross: "0", net: "0" };
  }

  const topProducts = await db.execute<{ product: string; variant: string; qty: string; amount: string }>(sql`
    select p.name product, v.name variant, sum(sl.base_quantity) qty, sum(sl.net) amount
    from sale_lines sl join sales s on s.id=sl.sale_id join product_variants v on v.id=sl.variant_id join products p on p.id=v.product_id
    where s.organization_id=${org} and s.status='posted' and s.date between ${from} and ${to}
    group by p.name, v.name order by amount desc limit 6`);

  const topDebtors = await db.execute<{ id: string; name: string; balance: string }>(sql`
    select c.id, c.name, sum(jl.debit-jl.credit) balance from journal_lines jl join customers c on c.id=jl.party_id
    where jl.account_id=${ar} and jl.party_type='customer' and c.organization_id=${org} group by c.id, c.name having sum(jl.debit-jl.credit) > 0 order by 3 desc limit 6`);

  const recent = await db.execute<{ kind: string; id: string; date: string; number: string; party: string; amount: string; created_at: string; href: string }>(sql`
    (select 'Sale' kind, s.id, s.date::text, s.number, c.name party, s.total amount, s.created_at::text, '/sales/'||s.id href from sales s join customers c on c.id=s.customer_id where s.organization_id=${org} and s.status='posted' order by s.created_at desc limit 8)
    union all
    (select case p.kind when 'receipt' then 'Receipt' when 'supplier_payment' then 'Payment' when 'customer_refund' then 'Refund out' else 'Refund in' end, p.id, p.date::text, p.number,
       coalesce(c.name, sp.name), p.amount, p.created_at::text, '/payments/'||p.id from payments p left join customers c on c.id=p.party_id and p.party_type='customer' left join suppliers sp on sp.id=p.party_id and p.party_type='supplier'
       where p.organization_id=${org} and p.status='posted' order by p.created_at desc limit 8)
    union all
    (select 'Purchase', pu.id, pu.date::text, pu.number, sp.name, pu.total, pu.created_at::text, '/purchases/'||pu.id from purchases pu join suppliers sp on sp.id=pu.supplier_id where pu.organization_id=${org} and pu.status='posted' order by pu.created_at desc limit 8)
    union all
    (select 'Expense', e.id, e.date::text, e.number, coalesce(e.payee, e.description), e.amount, e.created_at::text, '/expenses/'||e.id from expenses e where e.organization_id=${org} and e.status='posted' order by e.created_at desc limit 8)
    order by date desc, created_at desc limit 12`);

  const [counts] = await db.execute<{ customers: number; suppliers: number }>(sql`select (select count(*)::int from customers where organization_id=${org} and not is_walk_in) customers, (select count(*)::int from suppliers where organization_id=${org}) suppliers`);

  return {
    today, todayRow, period, balances, counts,
    netPosition: m(D(balances.receivable).minus(balances.payable)),
    stock: { saleValue: stock.sale_value, sellableBatches: stock.sellable_batches, provisional: stock.provisional, ...(canCost ? { cost: stock.cost, expiredValue: stock.expired_value, quarantinedValue: stock.quarantined_value } : {}) },
    cash: s.permissions.has("accounts.view") ? cash : [],
    trend, profitTrend, monthProfit, topProducts, topDebtors, recent,
  };
}
