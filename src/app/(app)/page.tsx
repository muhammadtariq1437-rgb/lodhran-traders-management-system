import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarDays, HandCoins, Landmark, PackagePlus, ShoppingCart, TrendingUp, UserPlus, Wallet, AlertTriangle, Boxes, Pill } from "lucide-react";
import { requireUser } from "@/server/auth";
import { dashboardData } from "@/server/queries/dashboard";
import { stockAlerts } from "@/server/queries/alerts";
import { resolvePeriod, formatDate, PERIODS } from "@/lib/dates";
import { formatMoney, D } from "@/lib/money";
import { Badge, ButtonLink, Card, Money, Stat, Table, EmptyState } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { TrendChart, RankBars } from "@/components/client/charts";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("dashboard.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const [d, alerts] = await Promise.all([dashboardData(s, p.from, p.to), s.permissions.has("inventory.view") ? stockAlerts(s.organizationId) : Promise.resolve([])]);
  const canProfit = s.permissions.has("profit.view");
  const canCost = s.permissions.has("costs.view");
  const periodLabel = PERIODS.find((x) => x.key === p.key)?.label ?? "Period";
  const critical = alerts.filter((a) => a.severity !== "info");

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted">{d.counts.customers} customers · {d.counts.suppliers} suppliers · balances include old balances</p>
        </div>
      </div>

      {/* Big action tiles: the four things done every day */}
      <section aria-label="What do you want to do?" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          s.permissions.has("sales.create") && { href: "/pos", icon: <ShoppingCart className="size-7" />, title: "New bill", sub: "Sell medicines to a customer", main: true },
          s.permissions.has("products.manage") && { href: "/products?add=1", icon: <Pill className="size-7" />, title: "Add medicine", sub: "Name, rate and stock" },
          s.permissions.has("purchases.create") && { href: "/purchases/new", icon: <PackagePlus className="size-7" />, title: "Add stock", sub: "Medicines bought from supplier" },
          s.permissions.has("payments.receive") && { href: "/payments/new?kind=receipt", icon: <HandCoins className="size-7" />, title: "Receive payment", sub: "Money from a customer" },
        ].filter(Boolean).map((t) => { const x = t as { href: string; icon: React.ReactNode; title: string; sub: string; main?: boolean }; return (
          <Link key={x.href} href={x.href} className={`flex items-center gap-3 rounded-xl border p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${x.main ? "border-primary bg-primary text-white" : "border-line bg-white hover:border-primary"}`}>
            <span className={`grid size-12 shrink-0 place-items-center rounded-lg ${x.main ? "bg-white/15" : "bg-soft/40 text-primary"}`}>{x.icon}</span>
            <span className="min-w-0"><span className="block text-base font-bold">{x.title}</span><span className={`block text-xs ${x.main ? "text-white/80" : "text-muted"}`}>{x.sub}</span></span>
          </Link>
        ); })}
      </section>

      {/* Today strip */}
      <section className="grid overflow-hidden rounded-xl bg-navy text-white sm:grid-cols-2 xl:grid-cols-4" aria-label="Today">
        <div className="border-white/10 p-4 sm:border-r">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-soft/70"><CalendarDays className="size-3.5" />Today</p>
          <p className="mt-1 text-xl font-bold">{formatDate(d.today, "dd-MM-yyyy")}</p>
          <p className="mt-1 text-xs text-soft/70">Asia/Karachi</p>
        </div>
        <Link href={`/sales?period=today`} className="border-white/10 p-4 hover:bg-white/5 xl:border-r">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-soft/70">Sales today</p>
          <p className="num mt-1 text-xl font-bold">{formatMoney(d.todayRow.sales)}</p>
          <p className="mt-1 text-xs text-soft/70">{d.todayRow.sales_n} bills · {d.todayRow.customers_n} customers</p>
        </Link>
        <Link href={`/payments?period=today&kind=receipt`} className="border-white/10 p-4 hover:bg-white/5 sm:border-r">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-soft/70">Money received today</p>
          <p className="num mt-1 text-xl font-bold">{formatMoney(d.todayRow.coll)}</p>
          <p className="mt-1 text-xs text-soft/70">{d.todayRow.coll_n} payments · bought today {formatMoney(d.todayRow.purch)}</p>
        </Link>
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-soft/70">Customer dues change today</p>
          <p className="num mt-1 flex items-center gap-1 text-xl font-bold">
            {D(d.todayRow.dues).gt(0) ? <ArrowUpRight className="size-5 text-amber-300" /> : D(d.todayRow.dues).lt(0) ? <ArrowDownLeft className="size-5 text-green-300" /> : null}
            {formatMoney(d.todayRow.dues, { sign: true })}
          </p>
          <p className="mt-1 text-xs text-soft/70">How much customer dues went up or down</p>
        </div>
      </section>

      {/* Position */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Balances">
        <Stat label="To receive from customers" value={<Money value={d.balances.receivable} />} sub={`${d.balances.debtors} customers · paid you in advance ${formatMoney(d.balances.cust_adv)}`} href="/reports/receivables" />
        <Stat label="To pay to suppliers" value={<Money value={d.balances.payable} className="text-warning" />} sub={`${d.balances.creditors} suppliers · you paid in advance ${formatMoney(d.balances.supp_adv)}`} href="/reports/payables" tone="warning" />
        <Stat label="To receive minus to pay" value={<Money value={d.netPosition} />} sub="Money to receive minus money to pay. This is not profit." />
        <Stat label={`Sales · ${periodLabel}`} value={<Money value={d.period.sales} />} sub={`${d.period.sales_n} bills · money received ${formatMoney(d.period.coll)}`} href={`/sales?period=${p.key}`} />
        <Stat label="Stock value (at sale rate)" value={<Money value={d.stock.saleValue} />} sub={canCost && "cost" in d.stock ? `Buying cost ${formatMoney(d.stock.cost)} · ${d.stock.sellableBatches} batches to sell` : `${d.stock.sellableBatches} batches to sell`} href="/inventory" />
      </section>

      <div className="card overflow-hidden">
        <FilterBar search={false} period />
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label={`Purchases · ${periodLabel}`} value={<Money value={d.period.purch} />} href={`/purchases?period=${p.key}`} />
          <Stat label={`Expenses · ${periodLabel}`} value={<Money value={d.period.expenses} />} href={`/expenses?period=${p.key}`} />
          {canProfit && d.monthProfit ? (
            <>
              <Stat label="Profit on sales · this month" value={<Money value={d.monthProfit.gross} />} sub={`Sales after returns ${formatMoney(d.monthProfit.sales)} − cost of medicines sold ${formatMoney(D(d.monthProfit.sales).minus(d.monthProfit.gross))}`} icon={<TrendingUp className="size-4" />} tone="success" href="/profit-loss" />
              <Stat label="Final profit · this month" value={<Money value={d.monthProfit.net} colored />} sub={`Profit on sales ${formatMoney(d.monthProfit.gross)} − expenses & stock losses ${formatMoney(D(d.monthProfit.gross).minus(d.monthProfit.net))}`} href="/profit-loss" />
            </>
          ) : (
            <div className="sm:col-span-2 flex items-center rounded-xl border border-dashed border-line p-4 text-sm text-muted">Profit figures are restricted to the owner and authorized staff.</div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Sales vs purchases (monthly)">
          <TrendChart data={d.trend} series={[{ key: "sales", label: "Sales" }, { key: "purchases", label: "Purchases" }]} />
        </Card>
        <Card title="Cash & bank" actions={<Link href="/accounts" className="link text-xs">Open</Link>}>
          {d.cash.length === 0 ? <p className="text-sm text-muted">No access or no accounts.</p> : (
            <ul className="divide-y divide-line">
              {d.cash.map((c) => (
                <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                  <Link href={`/accounts/${c.id}`} className="flex items-center gap-2 hover:text-primary">{c.type === "bank" ? <Landmark className="size-4 text-muted" /> : <Banknote className="size-4 text-muted" />}{c.name}</Link>
                  <Money value={c.balance} colored className="font-semibold" />
                </li>
              ))}
              <li className="flex items-center justify-between pt-2 text-sm font-bold"><span>Total</span><Money value={d.cash.reduce((a, c) => a.plus(c.balance), D(0)).toString()} /></li>
            </ul>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {canProfit && (
          <Card title="Sales & profit (monthly)">
            <TrendChart type="line" data={d.profitTrend} series={[{ key: "revenue", label: "Sales after returns" }, { key: "gross", label: "Profit on sales" }, { key: "net", label: "Final profit", color: "#15803D" }]} />
          </Card>
        )}
        <Card title="Money received vs expenses (monthly)" className={canProfit ? "" : "xl:col-span-2"}>
          <TrendChart data={d.trend} series={[{ key: "collections", label: "Money received", color: "#15803D" }, { key: "expenses", label: "Expenses", color: "#B45309" }]} />
        </Card>
        <Card title={`Top medicines · ${periodLabel}`}>
          <RankBars items={d.topProducts.map((t) => ({ label: t.product, sub: t.variant, value: Number(t.amount) }))} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Recent transactions" padded={false} actions={<Link href="/reports" className="link text-xs">All reports</Link>}>
          {d.recent.length === 0 ? <EmptyState title="No transactions yet" description="Make your first bill or add stock to see activity here." /> : (
            <Table>
              <thead><tr><th className="th">Date</th><th className="th">Ref</th><th className="th">Type</th><th className="th">Customer / supplier</th><th className="th text-right">Amount</th></tr></thead>
              <tbody>
                {d.recent.map((r) => (
                  <tr key={r.kind + r.id} className="hover:bg-slate-50">
                    <td className="td num whitespace-nowrap">{formatDate(r.date)}</td>
                    <td className="td"><Link href={r.href} className="link">{r.number}</Link></td>
                    <td className="td"><Badge tone={r.kind === "Sale" ? "info" : r.kind === "Receipt" ? "success" : r.kind === "Expense" ? "warning" : "neutral"}>{({ Sale: "Bill", Receipt: "Money in", Payment: "Paid", Expense: "Expense" } as Record<string, string>)[r.kind] ?? r.kind}</Badge></td>
                    <td className="td max-w-[220px] truncate">{r.party}</td>
                    <td className="td text-right"><Money value={r.amount} /></td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Stock alerts" actions={<Link href="/inventory/alerts" className="link text-xs">View all</Link>}>
            {!s.permissions.has("inventory.view") ? <p className="text-sm text-muted">No access.</p> : critical.length === 0 && alerts.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-success"><Boxes className="size-4" />No expiry, reorder or stock exceptions right now.</p>
            ) : (
              <ul className="space-y-2">
                {alerts.slice(0, 6).map((a, i) => (
                  <li key={i}>
                    <Link href={a.href} className="flex items-start gap-2 rounded-lg p-1.5 text-sm hover:bg-slate-50">
                      <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${a.severity === "critical" ? "text-danger" : a.severity === "warning" ? "text-warning" : "text-primary"}`} />
                      <span className="min-w-0"><span className="block font-semibold">{a.title}</span><span className="block truncate text-xs text-muted">{a.detail}</span></span>
                    </Link>
                  </li>
                ))}
                {alerts.length > 6 && <li className="text-xs text-muted">+{alerts.length - 6} more</li>}
              </ul>
            )}
            {canCost && "expiredValue" in d.stock && (D(d.stock.expiredValue ?? 0).gt(0) || D(d.stock.quarantinedValue ?? 0).gt(0)) && (
              <p className="mt-3 border-t border-line pt-2 text-xs text-muted">Stuck stock (at cost): expired {formatMoney(d.stock.expiredValue)} · on hold {formatMoney(d.stock.quarantinedValue)}</p>
            )}
          </Card>
          <Card title="Biggest unpaid balances">
            <RankBars items={d.topDebtors.map((t) => ({ label: t.name, value: Number(t.balance), href: `/customers/${t.id}` }))} />
          </Card>
        </div>
      </div>
    </div>
  );
}
