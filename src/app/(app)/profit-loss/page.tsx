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
      {(cur.provisionalSales > 0 || cur.openStockExceptions > 0) && <Alert tone="warning" title="Profit may change">{cur.provisionalSales} bill(s) have medicines with unknown buying cost, and {cur.openStockExceptions} bill(s) sold more than the stock showed. Fix them on the Sold without stock page; profit may change after that.</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sales after returns" value={<Money value={cur.netSales} />} sub={`Total sales ${formatMoney(cur.grossSales)}`} />
        <Stat label="Profit on sales" value={<Money value={cur.grossProfit} colored />} sub={`Profit ${cur.grossMargin ?? "—"}% of sales`} tone="success" />
        <Stat label="Expenses" value={<Money value={cur.operatingExpenses} />} sub="Bilty, rent, salaries, software…" />
        <Stat label="Final profit" value={<Money value={cur.netProfit} colored />} sub={`Profit ${cur.netMargin ?? "—"}% of sales`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card title="Statement" padded={false}>
          <div className="overflow-x-auto"><table className="w-full min-w-[480px]">
            <thead><tr><th className="th">Line</th><th className="th text-right">This period</th><th className="th text-right">Previous</th><th className="th text-right">Change</th></tr></thead>
            <tbody>
              <Line label="Total sales" value={cur.grossSales} prevValue={before.grossSales} />
              <Line label="Minus discounts" value={cur.discounts} prevValue={before.discounts} neg indent />
              <Line label="Minus returns" value={cur.returns} prevValue={before.returns} neg indent />
              <Line label="Sales after returns (without tax)" value={cur.netSales} prevValue={before.netSales} strong />
              <Line label="Buying cost of medicines sold" value={cur.cogs} prevValue={before.cogs} neg />
              <Line label="Profit on sales" value={cur.grossProfit} prevValue={before.grossProfit} strong />
              {cur.expenseBreakdown.map((e) => <Line key={e.account} label={e.account} value={e.amount} prevValue={before.expenseBreakdown.find((x) => x.account === e.account)?.amount ?? "0"} neg indent />)}
              <Line label="Expenses" value={cur.operatingExpenses} prevValue={before.operatingExpenses} neg />
              <Line label="Stock losses (damaged / expired)" value={cur.inventoryLosses} prevValue={before.inventoryLosses} neg />
              <Line label="Other income" value={cur.otherIncome} prevValue={before.otherIncome} />
              <Line label="Other expenses (cash adjustments)" value={cur.otherExpenses} prevValue={before.otherExpenses} neg />
              <Line label="Final profit" value={cur.netProfit} prevValue={before.netProfit} strong />
            </tbody>
          </table></div>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">Profit counts only the medicines you sold. Money received from customers or paid to suppliers is not profit and not an expense.</p>
        </Card>
        <div className="space-y-4">
          <Card title="12-month trend"><TrendChart type="line" data={trend.map((t) => ({ month: t.month, net_sales: t.net_sales, gross: String(Number(t.net_sales) - Number(t.cogs)), net: String(Number(t.net_sales) - Number(t.cogs) - Number(t.expenses) - Number(t.losses) + Number(t.other)) }))} series={[{ key: "net_sales", label: "Sales after returns" }, { key: "gross", label: "Profit on sales" }, { key: "net", label: "Final profit", color: "#15803D" }]} /></Card>
          <Card title="Expenses by type"><RankBars items={cur.expenseBreakdown.map((e) => ({ label: e.account, value: Number(e.amount) }))} /></Card>
          <Card title="Open"><ul className="space-y-1 text-sm"><li><Link className="link" href={`/reports/product-profit?period=${p.key}&from=${p.from}&to=${p.to}`}>Profit by medicine</Link></li><li><Link className="link" href={`/reports/customer-profit?period=${p.key}&from=${p.from}&to=${p.to}`}>Profit by customer</Link></li><li><Link className="link" href={`/reports/expenses?period=${p.key}&from=${p.from}&to=${p.to}`}>Expenses by category</Link></li><li><Link className="link" href={`/sales?period=${p.key}&from=${p.from}&to=${p.to}`}>Bills in period</Link></li></ul></Card>
        </div>
      </div>
    </div>
  );
}
