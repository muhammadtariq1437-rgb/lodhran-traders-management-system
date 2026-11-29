import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { Permission } from "@/lib/permissions";
import { D, m } from "@/lib/money";
import { addDays, daysBetween, todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import type { SessionUser } from "../auth";
import { accountId, trialBalance } from "../accounting/ledger";
import { getSettings } from "../core/settings";
import { profitAndLoss, productProfitability, customerProfitability } from "./pnl";

export type ColType = "text" | "money" | "qty" | "date" | "link" | "pct";
export type Col = { key: string; label: string; type?: ColType; hrefKey?: string };
export type ReportResult = { columns: Col[]; rows: Record<string, string | number | null>[]; totals?: Record<string, string>; notes?: string[] };
export type ReportParams = { from: string; to: string; q?: string; party?: string; asOf: string };
export type ReportDef = { key: string; title: string; group: string; description: string; perms: Permission[]; period: boolean; run: (s: SessionUser, p: ReportParams) => Promise<ReportResult> };

const sumCol = (rows: Record<string, unknown>[], k: string) => m(rows.reduce((a, r) => a.plus(D(r[k] as string)), D(0)));
const totals = (rows: Record<string, unknown>[], keys: string[]) => Object.fromEntries(keys.map((k) => [k, sumCol(rows, k)]));
const like = (q?: string) => (q ? `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null);

async function aging(s: SessionUser, kind: "customer" | "supplier", asOf: string): Promise<ReportResult> {
  const settings = await getSettings(db, s.organizationId);
  const b = settings.aging.buckets; // e.g. [30,60,90]
  const acc = await accountId(db, s.organizationId, kind === "customer" ? "AR" : "AP");
  const sign = kind === "customer" ? sql`jl.debit - jl.credit` : sql`jl.credit - jl.debit`;
  const table = kind === "customer" ? "customers" : "suppliers";
  const parties = await db.execute<{ id: string; name: string; code: string; terms: number | null; balance: string }>(sql`
    select p.id, p.name, p.code, p.payment_terms_days terms, sum(${sign}) balance from journal_lines jl join journal_entries je on je.id=jl.entry_id join ${sql.raw(table)} p on p.id=jl.party_id
    where jl.account_id=${acc} and jl.party_type=${kind} and je.date <= ${asOf} and p.organization_id=${s.organizationId} group by p.id having sum(${sign}) <> 0 order by 5 desc`);
  // Charges (invoices/openings) newest first; the outstanding balance is attributed to the most recent charges (FIFO settlement).
  const charges = await db.execute<{ party_id: string; date: string; amount: string }>(sql`
    select jl.party_id, je.date::text, ${kind === "customer" ? sql`jl.debit` : sql`jl.credit`} amount from journal_lines jl join journal_entries je on je.id=jl.entry_id
    where jl.account_id=${acc} and jl.party_type=${kind} and je.date <= ${asOf} and ${kind === "customer" ? sql`jl.debit` : sql`jl.credit`} > 0
      and je.source_type in ('sale','purchase','opening_balance') order by je.date desc, je.created_at desc`);
  const labels = ["Current", `1–${b[0]}`, ...b.slice(1).map((x, i) => `${b[i] + 1}–${x}`), `>${b[b.length - 1]}`];
  const rows = parties.map((p) => {
    const buckets = labels.map(() => D(0));
    let advance = D(0);
    let left = D(p.balance);
    if (left.lt(0)) { advance = left.neg(); left = D(0); }
    for (const c of charges.filter((x) => x.party_id === p.id)) {
      if (left.lte(0)) break;
      const amt = D(c.amount).gt(left) ? left : D(c.amount);
      const due = addDays(c.date, p.terms ?? 0);
      const overdue = daysBetween(due, asOf);
      let idx = 0;
      if (overdue > 0) { idx = b.findIndex((x) => overdue <= x) + 1; if (idx === 0) idx = labels.length - 1; }
      buckets[idx] = buckets[idx].plus(amt);
      left = left.minus(amt);
    }
    if (left.gt(0)) buckets[labels.length - 1] = buckets[labels.length - 1].plus(left);
    return { name: p.name, href: `/${table}/${p.id}`, code: p.code, terms: p.terms != null ? `${p.terms} d` : "fallback: invoice date", balance: m(p.balance), advance: m(advance), ...Object.fromEntries(buckets.map((v, i) => [`b${i}`, m(v)])) };
  });
  return {
    columns: [{ key: "name", label: kind === "customer" ? "Customer" : "Supplier", type: "link", hrefKey: "href" }, { key: "code", label: "Code" }, { key: "terms", label: "Due basis" },
      ...labels.map((l, i) => ({ key: `b${i}`, label: l, type: "money" as const })), { key: "advance", label: "Advance", type: "money" }, { key: "balance", label: "Net balance", type: "money" }],
    rows, totals: totals(rows, [...labels.map((_, i) => `b${i}`), "advance", "balance"]),
    notes: [`As of ${asOf}. Due date = document date + party payment terms; parties without terms use the invoice date (labelled fallback). Outstanding balances are matched to the most recent charges first.`],
  };
}

export const REPORTS: ReportDef[] = [
  // ───── Sales
  { key: "sales-by-date", title: "Sales by date", group: "Sales", description: "Daily invoices, cash vs credit, discounts and returns", perms: ["sales.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`
      with d as (select s.date, count(*) n, sum(s.gross_total) gross, sum(s.line_discount_total + s.invoice_discount) disc, sum(s.tax) tax, sum(s.total) total, sum(s.paid) paid,
        sum(case when s.sale_type='cash' then s.total else 0 end) cash, sum(case when s.sale_type<>'cash' then s.total else 0 end) credit
        from sales s where s.organization_id=${s.organizationId} and s.status='posted' and s.date between ${p.from} and ${p.to} group by s.date),
      r as (select date, sum(total) returns from sale_returns where organization_id=${s.organizationId} and status='posted' and date between ${p.from} and ${p.to} group by date)
      select coalesce(d.date, r.date)::text date, coalesce(d.n,0)::text invoices, coalesce(d.gross,0)::text gross, coalesce(d.disc,0)::text disc, coalesce(d.tax,0)::text tax, coalesce(d.total,0)::text total, coalesce(d.cash,0)::text cash, coalesce(d.credit,0)::text credit, coalesce(d.paid,0)::text paid, coalesce(r.returns,0)::text returns
      from d full join r on r.date=d.date order by 1`);
    return { columns: [{ key: "date", label: "Date", type: "date" }, { key: "invoices", label: "Invoices" }, { key: "gross", label: "Gross", type: "money" }, { key: "disc", label: "Discounts", type: "money" }, { key: "tax", label: "Tax", type: "money" }, { key: "total", label: "Invoice total", type: "money" }, { key: "cash", label: "Cash sales", type: "money" }, { key: "credit", label: "Credit/partial", type: "money" }, { key: "paid", label: "Received at sale", type: "money" }, { key: "returns", label: "Returns", type: "money" }],
      rows, totals: totals(rows, ["gross", "disc", "tax", "total", "cash", "credit", "paid", "returns"]) };
  } },
  { key: "sales-by-customer", title: "Sales by customer", group: "Sales", description: "Invoiced, returned and received per customer", perms: ["sales.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`
      select c.name, '/customers/'||c.id href, c.code, count(distinct sa.id)::text invoices, coalesce(sum(sa.total),0)::text total,
        coalesce((select sum(r.total) from sale_returns r where r.customer_id=c.id and r.status='posted' and r.date between ${p.from} and ${p.to}),0)::text returns,
        coalesce((select sum(pm.amount) from payments pm where pm.party_id=c.id and pm.kind='receipt' and pm.status='posted' and pm.date between ${p.from} and ${p.to}),0)::text received
      from customers c join sales sa on sa.customer_id=c.id and sa.status='posted' and sa.date between ${p.from} and ${p.to}
      where c.organization_id=${s.organizationId} ${like(p.q) ? sql`and c.name ilike ${like(p.q)}` : sql``} group by c.id order by sum(sa.total) desc`);
    return { columns: [{ key: "name", label: "Customer", type: "link", hrefKey: "href" }, { key: "code", label: "Code" }, { key: "invoices", label: "Invoices" }, { key: "total", label: "Sales", type: "money" }, { key: "returns", label: "Returns", type: "money" }, { key: "received", label: "Received", type: "money" }], rows, totals: totals(rows, ["total", "returns", "received"]) };
  } },
  { key: "sales-by-product", title: "Sales by product / variant", group: "Sales", description: "Quantity and net value sold per variant", perms: ["sales.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`
      select pr.name product, v.name variant, v.sku, u.name unit, sum(sl.base_quantity)::text qty, sum(sl.net - sl.allocated_invoice_discount)::text net, count(distinct sl.sale_id)::text invoices
      from sale_lines sl join sales sa on sa.id=sl.sale_id join product_variants v on v.id=sl.variant_id join products pr on pr.id=v.product_id join units u on u.id=v.base_unit_id
      where sa.organization_id=${s.organizationId} and sa.status='posted' and sa.date between ${p.from} and ${p.to} ${like(p.q) ? sql`and pr.name ilike ${like(p.q)}` : sql``}
      group by pr.name, v.name, v.sku, u.name order by 6 desc`);
    return { columns: [{ key: "product", label: "Medicine" }, { key: "variant", label: "Variant" }, { key: "sku", label: "SKU" }, { key: "qty", label: "Qty (base)", type: "qty" }, { key: "unit", label: "Unit" }, { key: "invoices", label: "Invoices" }, { key: "net", label: "Net sales", type: "money" }], rows, totals: totals(rows, ["net"]) };
  } },
  { key: "sales-by-employee", title: "Sales by employee", group: "Sales", description: "Invoices posted by each user", perms: ["sales.view", "reports.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select coalesce(u.name,'System') employee, count(*)::text invoices, sum(sa.total)::text total, sum(sa.paid)::text paid from sales sa left join users u on u.id=sa.created_by
      where sa.organization_id=${s.organizationId} and sa.status='posted' and sa.date between ${p.from} and ${p.to} group by u.name order by 3 desc`);
    return { columns: [{ key: "employee", label: "Employee" }, { key: "invoices", label: "Invoices" }, { key: "total", label: "Sales", type: "money" }, { key: "paid", label: "Collected at sale", type: "money" }], rows, totals: totals(rows, ["total", "paid"]) };
  } },
  { key: "sales-returns", title: "Sales returns", group: "Sales", description: "Returned quantities and credits", perms: ["sales.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select r.number, '/sales/returns/'||r.id href, r.date::text, c.name customer, sa.number invoice, r.reason, r.settlement, r.total::text total
      from sale_returns r join customers c on c.id=r.customer_id join sales sa on sa.id=r.sale_id where r.organization_id=${s.organizationId} and r.status='posted' and r.date between ${p.from} and ${p.to} order by r.date`);
    return { columns: [{ key: "number", label: "Return", type: "link", hrefKey: "href" }, { key: "date", label: "Date", type: "date" }, { key: "customer", label: "Customer" }, { key: "invoice", label: "Invoice" }, { key: "reason", label: "Reason" }, { key: "settlement", label: "Settlement" }, { key: "total", label: "Credit", type: "money" }], rows, totals: totals(rows, ["total"]) };
  } },
  { key: "outstanding-invoices", title: "Outstanding sales invoices", group: "Sales", description: "Unpaid invoice amounts with days outstanding", perms: ["sales.view", "customers.view"], period: false, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`
      select * from (select sa.number, '/sales/'||sa.id href, sa.date::text, c.name customer, c.payment_terms_days terms, sa.total::text total,
        (sa.total - coalesce((select sum(pa.amount) from payment_allocations pa join payments pm on pm.id=pa.payment_id where pa.document_type='sale' and pa.document_id=sa.id and pm.status='posted'),0)
          - coalesce((select sum(r.total) from sale_returns r where r.sale_id=sa.id and r.status='posted' and r.settlement='adjust_balance'),0))::text outstanding
        from sales sa join customers c on c.id=sa.customer_id where sa.organization_id=${s.organizationId} and sa.status='posted') x where outstanding::numeric > 0 order by date`);
    const out = rows.map((r) => ({ ...r, days: String(Math.max(0, daysBetween(addDays(r.date, Number(r.terms ?? 0)), p.asOf))) }));
    return { columns: [{ key: "number", label: "Invoice", type: "link", hrefKey: "href" }, { key: "date", label: "Date", type: "date" }, { key: "customer", label: "Customer" }, { key: "total", label: "Total", type: "money" }, { key: "outstanding", label: "Outstanding", type: "money" }, { key: "days", label: "Days overdue" }], rows: out, totals: totals(out, ["total", "outstanding"]),
      notes: ["Invoice-level allocations only. Unallocated receipts reduce the customer's general balance (see Receivables aging)."] };
  } },
  // ───── Purchases
  { key: "purchases-by-supplier", title: "Purchases by supplier", group: "Purchases", description: "Purchased, returned and paid per supplier", perms: ["purchases.view", "costs.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select sp.name, '/suppliers/'||sp.id href, count(*)::text n, sum(pu.total)::text total,
        coalesce((select sum(r.total) from purchase_returns r where r.supplier_id=sp.id and r.status='posted' and r.date between ${p.from} and ${p.to}),0)::text returns,
        coalesce((select sum(pm.amount) from payments pm where pm.party_id=sp.id and pm.kind='supplier_payment' and pm.status='posted' and pm.date between ${p.from} and ${p.to}),0)::text paid
      from purchases pu join suppliers sp on sp.id=pu.supplier_id where pu.organization_id=${s.organizationId} and pu.status='posted' and pu.date between ${p.from} and ${p.to} group by sp.id order by 4 desc`);
    return { columns: [{ key: "name", label: "Supplier", type: "link", hrefKey: "href" }, { key: "n", label: "Purchases" }, { key: "total", label: "Total", type: "money" }, { key: "returns", label: "Returns", type: "money" }, { key: "paid", label: "Paid", type: "money" }], rows, totals: totals(rows, ["total", "returns", "paid"]) };
  } },
  { key: "purchases-by-date", title: "Purchases by date & type", group: "Purchases", description: "Daily purchases split by cash/credit/partial", perms: ["purchases.view", "costs.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select pu.date::text date, count(*)::text n, sum(pu.total)::text total, sum(case when pu.payment_type='cash' then pu.total else 0 end)::text cash, sum(case when pu.payment_type<>'cash' then pu.total else 0 end)::text credit, sum(pu.freight)::text freight, sum(pu.paid)::text paid
      from purchases pu where pu.organization_id=${s.organizationId} and pu.status='posted' and pu.date between ${p.from} and ${p.to} group by pu.date order by 1`);
    return { columns: [{ key: "date", label: "Date", type: "date" }, { key: "n", label: "Purchases" }, { key: "total", label: "Total", type: "money" }, { key: "cash", label: "Cash", type: "money" }, { key: "credit", label: "Credit/partial", type: "money" }, { key: "freight", label: "Freight", type: "money" }, { key: "paid", label: "Paid at purchase", type: "money" }], rows, totals: totals(rows, ["total", "cash", "credit", "freight", "paid"]) };
  } },
  { key: "purchases-by-product", title: "Purchases by product", group: "Purchases", description: "Quantities and landed cost received", perms: ["purchases.view", "costs.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select pr.name product, v.name variant, sum(pl.base_quantity)::text qty, sum(pl.landed_cost)::text cost, (sum(pl.landed_cost)/nullif(sum(pl.base_quantity),0))::numeric(16,2)::text avg
      from purchase_lines pl join purchases pu on pu.id=pl.purchase_id join product_variants v on v.id=pl.variant_id join products pr on pr.id=v.product_id
      where pu.organization_id=${s.organizationId} and pu.status='posted' and pu.date between ${p.from} and ${p.to} group by pr.name, v.name order by 4 desc`);
    return { columns: [{ key: "product", label: "Medicine" }, { key: "variant", label: "Variant" }, { key: "qty", label: "Qty (base)", type: "qty" }, { key: "cost", label: "Landed cost", type: "money" }, { key: "avg", label: "Avg unit cost", type: "money" }], rows, totals: totals(rows, ["cost"]) };
  } },
  { key: "purchase-returns", title: "Purchase returns", group: "Purchases", description: "Stock returned to suppliers", perms: ["purchases.view", "costs.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select r.number, '/purchases/returns/'||r.id href, r.date::text, sp.name supplier, pu.number purchase, r.reason, r.total::text total from purchase_returns r join suppliers sp on sp.id=r.supplier_id join purchases pu on pu.id=r.purchase_id where r.organization_id=${s.organizationId} and r.status='posted' and r.date between ${p.from} and ${p.to} order by r.date`);
    return { columns: [{ key: "number", label: "Return", type: "link", hrefKey: "href" }, { key: "date", label: "Date", type: "date" }, { key: "supplier", label: "Supplier" }, { key: "purchase", label: "Purchase" }, { key: "reason", label: "Reason" }, { key: "total", label: "Credit", type: "money" }], rows, totals: totals(rows, ["total"]) };
  } },
  // ───── Parties
  { key: "receivables", title: "Receivables aging (customers)", group: "Parties", description: "Customer balances by age bucket, with advances", perms: ["customers.view"], period: false, run: (s, p) => aging(s, "customer", p.asOf) },
  { key: "payables", title: "Payables aging (suppliers)", group: "Parties", description: "Supplier balances by age bucket", perms: ["suppliers.view"], period: false, run: (s, p) => aging(s, "supplier", p.asOf) },
  { key: "payment-history", title: "Payment history", group: "Parties", description: "Receipts, supplier payments and refunds", perms: ["payments.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select pm.number, '/payments/'||pm.id href, pm.date::text, pm.kind, coalesce(c.name, sp.name) party, pm.method, m.name account, pm.reference, pm.amount::text amount
      from payments pm left join customers c on c.id=pm.party_id and pm.party_type='customer' left join suppliers sp on sp.id=pm.party_id and pm.party_type='supplier' join money_accounts m on m.id=pm.money_account_id
      where pm.organization_id=${s.organizationId} and pm.status='posted' and pm.date between ${p.from} and ${p.to} ${isUuid(p.party) ? sql`and pm.party_id=${p.party}` : sql``} order by pm.date`);
    return { columns: [{ key: "number", label: "Number", type: "link", hrefKey: "href" }, { key: "date", label: "Date", type: "date" }, { key: "kind", label: "Type" }, { key: "party", label: "Party" }, { key: "method", label: "Method" }, { key: "account", label: "Account" }, { key: "reference", label: "Reference" }, { key: "amount", label: "Amount", type: "money" }], rows, totals: totals(rows, ["amount"]) };
  } },
  // ───── Inventory
  { key: "stock-valuation", title: "Stock valuation", group: "Inventory", description: "Quantity, cost value, sale value, expired, quarantined and negative by variant", perms: ["inventory.view", "costs.view"], period: false, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`
      select pr.name product, v.name variant, u.name unit,
        coalesce(sum(case when b.status='active' and (b.expiry_date is null or b.expiry_date >= ${p.asOf}) and b.available_qty>0 then b.available_qty end),0)::text sellable,
        coalesce(sum(case when b.available_qty>0 and b.status in ('active','quarantined') then b.available_qty*coalesce(b.unit_cost,0) end),0)::numeric(16,2)::text cost,
        coalesce(sum(case when b.status='active' and (b.expiry_date is null or b.expiry_date >= ${p.asOf}) and b.available_qty>0 then b.available_qty*coalesce(b.sale_rate, v.default_sale_rate, 0) end),0)::numeric(16,2)::text sale,
        coalesce(sum(case when b.available_qty>0 and b.expiry_date < ${p.asOf} then b.available_qty*coalesce(b.unit_cost,0) end),0)::numeric(16,2)::text expired,
        coalesce(sum(case when b.available_qty>0 and b.status='quarantined' then b.available_qty*coalesce(b.unit_cost,0) end),0)::numeric(16,2)::text quarantined,
        coalesce(sum(case when b.available_qty<0 then b.available_qty end),0)::text negative,
        count(*) filter (where b.unit_cost is null and b.available_qty<>0)::text provisional
      from product_variants v join products pr on pr.id=v.product_id join units u on u.id=v.base_unit_id left join batches b on b.variant_id=v.id
      where v.organization_id=${s.organizationId} group by pr.name, v.name, u.name order by pr.name`);
    return { columns: [{ key: "product", label: "Medicine" }, { key: "variant", label: "Variant" }, { key: "unit", label: "Unit" }, { key: "sellable", label: "Sellable qty", type: "qty" }, { key: "cost", label: "Value at cost", type: "money" }, { key: "sale", label: "Potential sale value", type: "money" }, { key: "expired", label: "Expired (cost)", type: "money" }, { key: "quarantined", label: "Quarantined (cost)", type: "money" }, { key: "negative", label: "Negative qty", type: "qty" }, { key: "provisional", label: "Batches w/o cost" }],
      rows, totals: totals(rows, ["cost", "sale", "expired", "quarantined"]), notes: ["Valued at each batch's actual acquisition cost. Batches with unknown cost are counted at zero and listed as provisional."] };
  } },
  { key: "expiry", title: "Expiry report", group: "Inventory", description: "Batches expiring in the next 90 days and already expired", perms: ["inventory.view"], period: false, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select b.batch_no, '/inventory/batches/'||b.id href, pr.name || ' — ' || v.name product, b.expiry_date::text expiry, (b.expiry_date - ${p.asOf}::date)::text days, b.available_qty::text qty, b.status
      from batches b join product_variants v on v.id=b.variant_id join products pr on pr.id=v.product_id where b.organization_id=${s.organizationId} and b.available_qty>0 and b.expiry_date <= ${addDays(p.asOf, 90)} and b.status in ('active','quarantined') order by b.expiry_date`);
    return { columns: [{ key: "batch_no", label: "Batch", type: "link", hrefKey: "href" }, { key: "product", label: "Medicine" }, { key: "expiry", label: "Expiry", type: "date" }, { key: "days", label: "Days left" }, { key: "qty", label: "Qty", type: "qty" }, { key: "status", label: "Status" }], rows };
  } },
  { key: "reorder", title: "Low / out of stock", group: "Inventory", description: "Variants at or below reorder level", perms: ["inventory.view"], period: false, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select * from (select pr.name product, v.name variant, v.reorder_level::text reorder, coalesce(sum(case when b.status='active' and (b.expiry_date is null or b.expiry_date>=${p.asOf}) then b.available_qty end),0)::text sellable
      from product_variants v join products pr on pr.id=v.product_id left join batches b on b.variant_id=v.id where v.organization_id=${s.organizationId} and v.status='active' group by pr.name, v.name, v.reorder_level) x
      where sellable::numeric <= coalesce(reorder::numeric, 0) order by product`);
    return { columns: [{ key: "product", label: "Medicine" }, { key: "variant", label: "Variant" }, { key: "sellable", label: "Sellable", type: "qty" }, { key: "reorder", label: "Reorder level", type: "qty" }], rows };
  } },
  { key: "stock-reconciliation", title: "Stock reconciliation", group: "Inventory", description: "Batch quantities vs movement ledger, and GL inventory vs batch valuation", perms: ["inventory.view", "costs.view"], period: false, run: async (s) => {
    const rows = await db.execute<Record<string, string>>(sql`select b.batch_no, '/inventory/batches/'||b.id href, pr.name product, b.available_qty::text batch_qty, coalesce(sum(m.quantity),0)::text movement_qty, (b.available_qty - coalesce(sum(m.quantity),0))::text diff
      from batches b join product_variants v on v.id=b.variant_id join products pr on pr.id=v.product_id left join stock_movements m on m.batch_id=b.id where b.organization_id=${s.organizationId} group by b.id, pr.name having b.available_qty <> coalesce(sum(m.quantity),0)`);
    const inv = await accountId(db, s.organizationId, "INVENTORY");
    const [gl] = await db.execute<{ gl: string }>(sql`select coalesce(sum(debit-credit),0)::text gl from journal_lines where account_id=${inv}`);
    const [bv] = await db.execute<{ v: string }>(sql`select coalesce(sum(available_qty*coalesce(unit_cost,0)),0)::numeric(16,2)::text v from batches where organization_id=${s.organizationId} and status <> 'voided'`);
    return { columns: [{ key: "batch_no", label: "Batch", type: "link", hrefKey: "href" }, { key: "product", label: "Medicine" }, { key: "batch_qty", label: "Batch qty", type: "qty" }, { key: "movement_qty", label: "Movements total", type: "qty" }, { key: "diff", label: "Difference", type: "qty" }], rows,
      notes: [rows.length === 0 ? "All batch quantities agree with the movement ledger." : `${rows.length} batch(es) disagree with the movement ledger — investigate.`,
        `Inventory control account (GL): Rs ${m(gl.gl)} · Batch valuation at cost: Rs ${bv.v} · Difference: Rs ${m(D(gl.gl).minus(bv.v))} (paisa rounding of unit costs, provisional-cost batches and open oversale exceptions explain small differences).`] };
  } },
  // ───── Financial
  { key: "expenses", title: "Expenses by category", group: "Financial", description: "Operating expenses per category and month", perms: ["expenses.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select c.name category, to_char(e.date,'YYYY-MM') as month, count(*)::text n, sum(e.amount)::text amount from expenses e join expense_categories c on c.id=e.category_id
      where e.organization_id=${s.organizationId} and e.status='posted' and e.date between ${p.from} and ${p.to} group by c.name, 2 order by 2, 4 desc`);
    return { columns: [{ key: "month", label: "Month" }, { key: "category", label: "Category" }, { key: "n", label: "Entries" }, { key: "amount", label: "Amount", type: "money" }], rows, totals: totals(rows, ["amount"]) };
  } },
  { key: "cash-flow", title: "Cash flow summary", group: "Financial", description: "Money in and out of all cash/bank accounts by source", perms: ["accounts.view", "reports.financial"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select replace(je.source_type,'_',' ') source, coalesce(sum(jl.debit),0)::text inflow, coalesce(sum(jl.credit),0)::text outflow, (coalesce(sum(jl.debit),0)-coalesce(sum(jl.credit),0))::text net
      from journal_lines jl join journal_entries je on je.id=jl.entry_id join money_accounts ma on ma.ledger_account_id=jl.account_id where ma.organization_id=${s.organizationId} and je.date between ${p.from} and ${p.to} group by je.source_type order by 1`);
    return { columns: [{ key: "source", label: "Source" }, { key: "inflow", label: "Inflow", type: "money" }, { key: "outflow", label: "Outflow", type: "money" }, { key: "net", label: "Net", type: "money" }], rows, totals: totals(rows, ["inflow", "outflow", "net"]), notes: ["Transfers between own accounts appear as equal inflow and outflow and net to zero."] };
  } },
  { key: "trial-balance", title: "Trial balance", group: "Financial", description: "Debit and credit totals for every ledger account", perms: ["reports.financial", "costs.view"], period: true, run: async (s, p) => {
    const tb = await trialBalance(db, s.organizationId, undefined, p.to);
    const rows = tb.filter((r) => !D(r.debit).isZero() || !D(r.credit).isZero()).map((r) => { const net = D(r.debit).minus(r.credit); return { code: r.code, name: r.name, type: r.type, debit: m(net.gt(0) ? net : 0), credit: m(net.lt(0) ? net.neg() : 0) }; });
    const t = totals(rows, ["debit", "credit"]);
    return { columns: [{ key: "code", label: "Code" }, { key: "name", label: "Account" }, { key: "type", label: "Type" }, { key: "debit", label: "Debit", type: "money" }, { key: "credit", label: "Credit", type: "money" }], rows, totals: t,
      notes: [`Cumulative to ${p.to}. ${D(t.debit).eq(t.credit) ? "Debits equal credits — the ledger balances." : "WARNING: the trial balance does not balance."}`] };
  } },
  { key: "journal", title: "General journal", group: "Financial", description: "Every posted journal entry and line", perms: ["reports.financial", "costs.view"], period: true, run: async (s, p) => {
    const rows = await db.execute<Record<string, string>>(sql`select je.number, je.date::text, replace(je.source_type,'_',' ') source, la.code || ' ' || la.name account, jl.debit::text debit, jl.credit::text credit, coalesce(jl.memo, je.memo) memo
      from journal_entries je join journal_lines jl on jl.entry_id=je.id join ledger_accounts la on la.id=jl.account_id where je.organization_id=${s.organizationId} and je.date between ${p.from} and ${p.to} order by je.date, je.number, jl.debit desc limit 5000`);
    return { columns: [{ key: "number", label: "Entry" }, { key: "date", label: "Date", type: "date" }, { key: "source", label: "Source" }, { key: "account", label: "Account" }, { key: "debit", label: "Debit", type: "money" }, { key: "credit", label: "Credit", type: "money" }, { key: "memo", label: "Memo" }], rows, totals: totals(rows, ["debit", "credit"]) };
  } },
  { key: "control-reconciliation", title: "Subledger reconciliation", group: "Financial", description: "Party subledgers vs AR/AP control accounts, cash accounts vs journal", perms: ["reports.financial"], period: false, run: async (s) => {
    const ar = await accountId(db, s.organizationId, "AR"), ap = await accountId(db, s.organizationId, "AP");
    const [r] = await db.execute<{ ar: string; ar_party: string; ap: string; ap_party: string }>(sql`select
      (select coalesce(sum(debit-credit),0) from journal_lines where account_id=${ar})::text ar, (select coalesce(sum(debit-credit),0) from journal_lines where account_id=${ar} and party_id is not null)::text ar_party,
      (select coalesce(sum(credit-debit),0) from journal_lines where account_id=${ap})::text ap, (select coalesce(sum(credit-debit),0) from journal_lines where account_id=${ap} and party_id is not null)::text ap_party`);
    const [unb] = await db.execute<{ n: number }>(sql`select count(*)::int n from (select entry_id from journal_lines where organization_id=${s.organizationId} group by entry_id having sum(debit)<>sum(credit)) x`);
    const rows = [
      { check: "Accounts receivable control = Σ customer balances", control: m(r.ar), detail: m(r.ar_party), diff: m(D(r.ar).minus(r.ar_party)) },
      { check: "Accounts payable control = Σ supplier balances", control: m(r.ap), detail: m(r.ap_party), diff: m(D(r.ap).minus(r.ap_party)) },
      { check: "Unbalanced journal entries", control: "0", detail: String(unb.n), diff: String(unb.n) },
    ];
    return { columns: [{ key: "check", label: "Check" }, { key: "control", label: "Control" }, { key: "detail", label: "Detail" }, { key: "diff", label: "Difference" }], rows, notes: ["All differences should be zero."] };
  } },
  { key: "product-profit", title: "Product profitability", group: "Financial", description: "Net sales, actual COGS and profit per variant (net of returns)", perms: ["profit.view"], period: true, run: async (s, p) => {
    const rows = await productProfitability({ organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions }, p.from, p.to);
    const out = rows.map((r) => ({ ...r, provisional: r.provisional ? "yes" : "", margin: D(r.net_sales).isZero() ? "" : D(r.profit).div(r.net_sales).mul(100).toFixed(1) }));
    return { columns: [{ key: "product", label: "Medicine" }, { key: "variant", label: "Variant" }, { key: "qty", label: "Qty", type: "qty" }, { key: "net_sales", label: "Net sales", type: "money" }, { key: "cogs", label: "COGS", type: "money" }, { key: "profit", label: "Gross profit", type: "money" }, { key: "margin", label: "Margin %", type: "pct" }, { key: "provisional", label: "Provisional cost" }], rows: out, totals: totals(out, ["net_sales", "cogs", "profit"]) };
  } },
  { key: "customer-profit", title: "Customer profitability", group: "Financial", description: "Net sales, COGS and gross profit per customer", perms: ["profit.view"], period: true, run: async (s, p) => {
    const rows = await customerProfitability({ organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions }, p.from, p.to);
    return { columns: [{ key: "customer", label: "Customer" }, { key: "code", label: "Code" }, { key: "net_sales", label: "Net sales (ex tax)", type: "money" }, { key: "cogs", label: "COGS", type: "money" }, { key: "profit", label: "Gross profit", type: "money" }], rows, totals: totals(rows, ["net_sales", "cogs", "profit"]) };
  } },
  { key: "pnl", title: "Profit & loss statement", group: "Financial", description: "Summary P&L (see Profit & loss page for trends)", perms: ["profit.view"], period: true, run: async (s, p) => {
    const r = await profitAndLoss({ organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions }, p.from, p.to);
    const rows = [["Gross sales", r.grossSales], ["Less: discounts", `-${r.discounts}`], ["Less: returns", `-${r.returns}`], ["Net sales", r.netSales], ["Cost of goods sold", `-${r.cogs}`], ["Gross profit", r.grossProfit],
      ...r.expenseBreakdown.map((e) => [`Expense: ${e.account}`, `-${e.amount}`]), ["Total operating expenses", `-${r.operatingExpenses}`], ["Inventory losses (net)", `-${r.inventoryLosses}`], ["Other income", r.otherIncome], ["Other expenses", `-${r.otherExpenses}`], ["NET PROFIT", r.netProfit]]
      .map(([line, amount]) => ({ line, amount: m(amount) }));
    return { columns: [{ key: "line", label: "Line" }, { key: "amount", label: "Amount", type: "money" }], rows, notes: [r.provisionalSales ? `${r.provisionalSales} invoice(s) include provisional (unknown) costs.` : "", `Gross margin ${r.grossMargin ?? "—"}% · Net margin ${r.netMargin ?? "—"}%`].filter(Boolean) };
  } },
];

export function findReport(key: string) { return REPORTS.find((r) => r.key === key); }
export function canRun(s: SessionUser, r: ReportDef) { return r.perms.every((p) => s.permissions.has(p)); }
export const defaultAsOf = () => todayPK();
