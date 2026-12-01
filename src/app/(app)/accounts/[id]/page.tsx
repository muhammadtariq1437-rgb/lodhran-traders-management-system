import Link from "next/link";
import { say } from "@/lib/words";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth";
import { cashBook } from "@/server/reports/cashbook";
import { resolvePeriod, formatDate } from "@/lib/dates";
import { D } from "@/lib/money";
import { isUuid } from "@/lib/paging";
import { Money, PageHeader, Stat, Table } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("accounts.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const sp = await searchParams;
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const book = await cashBook(s.organizationId, id, p.from, p.to).catch(() => null);
  if (!book) notFound();
  return (
    <div className="space-y-4">
      <PageHeader title={book.account.name} crumbs={[{ href: "/accounts", label: "Cash & bank" }, { label: book.account.name }]} description={`${say(book.account.type)} ${book.account.type === "cash" || book.account.type === "petty_cash" ? "book" : "history"} · ${formatDate(p.from)} to ${formatDate(p.to)}`} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Old balance" value={<Money value={book.opening} />} /><Stat label="Money in" value={<Money value={book.totalIn} />} tone="success" /><Stat label="Money out" value={<Money value={book.totalOut} />} /><Stat label="Final balance" value={<Money value={book.closing} colored />} />
      </div>
      <div className="card overflow-hidden">
        <FilterBar search={false} period pdfHref={`/api/pdf/report/cashbook?account=${id}`} />
        <Table>
          <thead><tr><th className="th">Date</th><th className="th">Reference</th><th className="th">Type</th><th className="th">Note</th><th className="th text-right">In</th><th className="th text-right">Out</th><th className="th text-right">Balance</th></tr></thead>
          <tbody>
            <tr className="bg-slate-50 font-semibold"><td className="td num">{formatDate(p.from)}</td><td className="td" colSpan={5}>Old balance</td><td className="td text-right"><Money value={book.opening} /></td></tr>
            {book.lines.map((l, i) => <tr key={i} className="hover:bg-slate-50"><td className="td num">{formatDate(l.date)}</td><td className="td">{l.href ? <Link className="link" href={l.href}>{l.reference}</Link> : l.reference}</td><td className="td">{l.type}</td><td className="td max-w-sm truncate text-muted">{l.narration}</td><td className="td text-right">{D(l.inflow).gt(0) && <Money value={l.inflow} />}</td><td className="td text-right">{D(l.outflow).gt(0) && <Money value={l.outflow} />}</td><td className="td text-right font-medium"><Money value={l.balance} colored /></td></tr>)}
            {book.lines.length === 0 && <tr><td colSpan={7} className="td text-center text-muted">No movements in this period.</td></tr>}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
