import Link from "next/link";
import { requireUser } from "@/server/auth";
import { profitAndLoss, previousPeriod, monthlyTrend } from "@/server/reports/pnl";
import { resolvePeriod, formatDate, addMonths, startOfMonth } from "@/lib/dates";
import { D, formatMoney } from "@/lib/money";
import { Alert, Card, Money, PageHeader, Stat } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { TrendChart, RankBars } from "@/components/client/charts";

export const metadata = { title: "Profit & loss" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("profit.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const ctx = { organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions };
  const prev = previousPeriod(p.from, p.to);
  const [cur, before, trend] = await Promise.all([profitAndLoss(ctx, p.from, p.to), profitAndLoss(ctx, prev.from, prev.to), monthlyTrend(ctx, startOfMonth(addMonths(p.to, -11)), p.to)]);
  const change = (a: string, b: string) => (D(b).isZero() ? null : D(a).minus(b).div(D(b).abs()).mul(100).toFixed(1));
  const Line = ({ label, value, prevValue, strong, neg, indent }: { label: string; value: string; prevValue?: string; strong?: boolean; neg?: boolean; indent?: boolean }) => (
    <tr className={strong ? "bg-slate-50 font-bold" : ""}>
      <td className={`td ${indent ? "pl-8 text-muted" : ""}`}>{label}</td>
      <td className="td text-right"><Money value={neg ? D(value).neg().toString() : value} /></td>
      <td className="td text-right text-muted">{prevValue !== undefined && <Money value={neg ? D(prevValue).neg().toString() : prevValue} />}</td>
      <td className="td text-right text-xs">{prevValue !== undefined && change(value, prevValue) !== null && <span className={Number(change(value, prevValue)) >= 0 ? "text-success" : "text-danger"}>{change(value, prevValue)}%</span>}</td>
    </tr>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Profit & loss" crumbs={[{ label: "Finance" }, { label: "Profit & loss" }]} description={`${formatDate(p.from)} to ${formatDate(p.to)} · compared with ${formatDate(prev.from)} to ${formatDate(prev.to)}`} />
      <div className="card overflow-hidden"><FilterBar search={false} period exportHref={s.permissions.has("data.export") ? "/api/export/pnl" : undefined} pdfHref="/api/pdf/report/pnl" /></div>
      {(cur.provisionalSales > 0 || cur.openStockExceptions > 0) && <Alert tone="warning" title="Provisional figures">{cur.provisionalSales} invoice(s) in this period include unknown (provisional) costs; {cur.openStockExceptions} stock exception(s) are open. Gross profit may change after reconciliation.</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Net sales" value={<Money value={cur.netSales} />} sub={`Gross ${formatMoney(cur.grossSales)}`} />
        <Stat label="Gross profit" value={<Money value={cur.grossProfit} colored />} sub={`Margin ${cur.grossMargin ?? "—"}%`} tone="success" />
        <Stat label="Operating expenses" value={<Money value={cur.operatingExpenses} />} sub="Bilty, rent, salaries, software…" />
        <Stat label="Net profit" value={<Money value={cur.netProfit} colored />} sub={`Margin ${cur.netMargin ?? "—"}%`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card title="Statement" padded={false}>
          <div className="overflow-x-auto"><table className="w-full min-w-[480px]">
            <thead><tr><th className="th">Line</th><th className="th text-right">This period</th><th className="th text-right">Previous</th><th className="th text-right">Change</th></tr></thead>
            <tbody>
              <Line label="Gross sales" value={cur.grossSales} prevValue={before.grossSales} />
              <Line label="Less: discounts" value={cur.discounts} prevValue={before.discounts} neg indent />
              <Line label="Less: returns" value={cur.returns} prevValue={before.returns} neg indent />
              <Line label="Net sales (excl. tax collected)" value={cur.netSales} prevValue={before.netSales} strong />
              <Line label="Cost of goods sold (actual batch costs)" value={cur.cogs} prevValue={before.cogs} neg />
              <Line label="Gross profit" value={cur.grossProfit} prevValue={before.grossProfit} strong />
              {cur.expenseBreakdown.map((e) => <Line key={e.account} label={e.account} value={e.amount} prevValue={before.expenseBreakdown.find((x) => x.account === e.account)?.amount ?? "0"} neg indent />)}
              <Line label="Operating expenses" value={cur.operatingExpenses} prevValue={before.operatingExpenses} neg />
              <Line label="Inventory losses (damage/expiry, net of gains)" value={cur.inventoryLosses} prevValue={before.inventoryLosses} neg />
              <Line label="Other income" value={cur.otherIncome} prevValue={before.otherIncome} />
              <Line label="Other expenses (cash adjustments)" value={cur.otherExpenses} prevValue={before.otherExpenses} neg />
              <Line label="Net operating profit" value={cur.netProfit} prevValue={before.netProfit} strong />
            </tbody>
          </table></div>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">Unsold stock stays in inventory. Receipts and supplier payments are not revenue or expense. Freight is counted once — either in COGS (capitalized) or as Bilty/Freight expense.</p>
        </Card>
        <div className="space-y-4">
          <Card title="12-month trend"><TrendChart type="line" data={trend.map((t) => ({ month: t.month, net_sales: t.net_sales, gross: String(Number(t.net_sales) - Number(t.cogs)), net: String(Number(t.net_sales) - Number(t.cogs) - Number(t.expenses) - Number(t.losses) + Number(t.other)) }))} series={[{ key: "net_sales", label: "Net sales" }, { key: "gross", label: "Gross profit" }, { key: "net", label: "Net profit", color: "#15803D" }]} /></Card>
          <Card title="Expense breakdown"><RankBars items={cur.expenseBreakdown.map((e) => ({ label: e.account, value: Number(e.amount) }))} /></Card>
          <Card title="Drill down"><ul className="space-y-1 text-sm"><li><Link className="link" href={`/reports/product-profit?period=${p.key}&from=${p.from}&to=${p.to}`}>Product profitability</Link></li><li><Link className="link" href={`/reports/customer-profit?period=${p.key}&from=${p.from}&to=${p.to}`}>Customer profitability</Link></li><li><Link className="link" href={`/reports/expenses?period=${p.key}&from=${p.from}&to=${p.to}`}>Expenses by category</Link></li><li><Link className="link" href={`/sales?period=${p.key}&from=${p.from}&to=${p.to}`}>Invoices in period</Link></li></ul></Card>
        </div>
      </div>
    </div>
  );
}
