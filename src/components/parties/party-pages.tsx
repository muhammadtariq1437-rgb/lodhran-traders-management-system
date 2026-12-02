import Link from "next/link";
import { signOff } from "@/server/saas/branding";
import { notFound } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { FileText, HandCoins, Pencil, ShoppingCart, Users, Truck, PackagePlus, Banknote } from "lucide-react";
import { db, schema } from "@/db";
import type { SessionUser } from "@/server/auth";
import { accountId } from "@/server/accounting/ledger";
import { partyStatement } from "@/server/reports/statements";
import { openDocuments } from "@/server/finance/payments";
import { resolvePeriod, formatDate, todayPK } from "@/lib/dates";
import { paging, likePattern, isUuid } from "@/lib/paging";
import { balanceLabel, D, formatMoney } from "@/lib/money";
import { waLink } from "@/lib/whatsapp";
import { Badge, ButtonLink, Card, DL, EmptyState, Money, PageHeader, Pagination, StatusBadge, Table, Field, Input, Select } from "@/components/ui";
import { FilterBar } from "@/components/client/filter-bar";
import { ActionForm, ConfirmButton } from "@/components/client/forms";
import { openingAction, removeCustomerPriceAction, setCustomerPriceAction } from "@/app/(app)/customers/actions";
import { CustomerPriceForm } from "./price-form";

type Kind = "customer" | "supplier";
const cfg = (k: Kind) => k === "customer"
  ? { table: "customers", base: "/customers", title: "Customers", one: "Customer", acc: "AR" as const, sign: sql`jl.debit - jl.credit`, docTable: "sales", docBase: "/sales", docParty: "customer_id" }
  : { table: "suppliers", base: "/suppliers", title: "Suppliers", one: "Supplier", acc: "AP" as const, sign: sql`jl.credit - jl.debit`, docTable: "purchases", docBase: "/purchases", docParty: "supplier_id" };

export async function PartyList({ kind, s, sp }: { kind: Kind; s: SessionUser; sp: Record<string, string | undefined> }) {
  const c = cfg(kind);
  const { page, limit, offset } = paging(sp);
  const q = sp.q?.trim() ?? "";
  const acc = await accountId(db, s.organizationId, c.acc);
  const bal = sp.balance;
  const sort = { name: sql`name`, balance: sql`balance desc`, last: sql`last_date desc nulls last` }[(sp.sort as "name" | "balance" | "last") ?? "name"] ?? sql`name`;
  const where = sql`p.organization_id=${s.organizationId} ${kind === "customer" ? sql`and not p.is_walk_in` : sql``}
    ${q ? sql`and (p.name ilike ${likePattern(q)} or p.code ilike ${likePattern(q)} or coalesce(p.phone,'') ilike ${likePattern(q)} or coalesce(p.city,'') ilike ${likePattern(q)})` : sql``}
    ${sp.status === "inactive" ? sql`and p.status='inactive'` : sp.status === "active" ? sql`and p.status='active'` : sql``}`;
  const base = sql`
    select p.id, p.code, p.name, p.phone, p.city, p.status,
      coalesce((select sum(${c.sign}) from journal_lines jl where jl.account_id=${acc} and jl.party_type=${kind} and jl.party_id=p.id),0) balance,
      (select max(d.date) from ${sql.raw(c.docTable)} d where d.${sql.raw(c.docParty)}=p.id and d.status='posted') last_date,
      coalesce((select sum(d.total) from ${sql.raw(c.docTable)} d where d.${sql.raw(c.docParty)}=p.id and d.status='posted'),0) doc_total,
      coalesce((select sum(pm.amount) from payments pm where pm.party_id=p.id and pm.party_type=${kind} and pm.status='posted' and pm.kind in ('receipt','supplier_payment')),0) paid_total
    from ${sql.raw(c.table)} p where ${where}`;
  const balFilter = bal === "due" ? sql`where balance > 0` : bal === "advance" ? sql`where balance < 0` : bal === "zero" ? sql`where balance = 0` : sql``;
  const rows = await db.execute<{ id: string; code: string; name: string; phone: string | null; city: string | null; status: string; balance: string; last_date: string | null; doc_total: string; paid_total: string }>(sql`
    select * from (${base}) x ${balFilter} order by ${sort} limit ${limit} offset ${offset}`);
  const [tot] = await db.execute<{ n: number; due: string; adv: string }>(sql`select count(*)::int n, coalesce(sum(case when balance>0 then balance end),0) due, coalesce(sum(case when balance<0 then -balance end),0) adv from (${base}) x ${balFilter}`);
  return (
    <div>
      <PageHeader title={c.title} crumbs={[{ label: c.title }]} description={`${tot.n} ${c.title.toLowerCase()} · ${kind === "customer" ? "to receive" : "to pay"} ${formatMoney(tot.due)} · paid in advance ${formatMoney(tot.adv)}`}
        actions={s.permissions.has(kind === "customer" ? "customers.manage" : "suppliers.manage") && <ButtonLink href={`${c.base}/new`}>{kind === "customer" ? <Users className="size-4" /> : <Truck className="size-4" />}New {c.one.toLowerCase()}</ButtonLink>} />
      <div className="card overflow-hidden">
        <FilterBar placeholder="Name, code, phone, city…" exportHref={`/api/export/${kind}s`}
          selects={[{ name: "balance", label: "Balance", options: [{ value: "due", label: kind === "customer" ? "To receive" : "To pay" }, { value: "advance", label: "Paid in advance" }, { value: "zero", label: "Fully paid" }] },
            { name: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
            { name: "sort", label: "Sort", options: [{ value: "name", label: "Name" }, { value: "balance", label: "Balance (high→low)" }, { value: "last", label: "Last transaction" }] }]} />
        {rows.length === 0 ? <EmptyState icon={<Users className="size-5" />} title={`No ${c.title.toLowerCase()} found`} /> : (
          <Table>
            <thead><tr><th className="th">Code</th><th className="th">Name</th><th className="th">Phone</th><th className="th">City</th><th className="th text-right">{kind === "customer" ? "Sales" : "Purchases"}</th><th className="th text-right">Payments</th><th className="th">Last activity</th><th className="th text-right">Balance</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="td num text-muted">{r.code}</td>
                  <td className="td"><Link className="link" href={`${c.base}/${r.id}`}>{r.name}</Link> {r.status !== "active" && <StatusBadge status={r.status} />}</td>
                  <td className="td num">{r.phone}</td><td className="td">{r.city}</td>
                  <td className="td text-right"><Money value={r.doc_total} /></td>
                  <td className="td text-right"><Money value={r.paid_total} /></td>
                  <td className="td num">{r.last_date ? formatDate(r.last_date) : "—"}</td>
                  <td className="td text-right"><Money value={r.balance} className="font-semibold" /> <Badge tone={D(r.balance).gt(0) ? "warning" : D(r.balance).lt(0) ? "success" : "neutral"}>{balanceLabel(r.balance, kind)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={limit} total={tot.n} baseParams={sp} />
      </div>
    </div>
  );
}

export async function PartyDetail({ kind, s, id, sp }: { kind: Kind; s: SessionUser; id: string; sp: Record<string, string | undefined> }) {
  const c = cfg(kind);
  if (!isUuid(id)) notFound();
  const party = kind === "customer"
    ? await db.query.customers.findFirst({ where: and(eq(schema.customers.id, id), eq(schema.customers.organizationId, s.organizationId)) })
    : await db.query.suppliers.findFirst({ where: and(eq(schema.suppliers.id, id), eq(schema.suppliers.organizationId, s.organizationId)) });
  if (!party) notFound();
  const p = resolvePeriod(sp.period ?? "12m", sp.from, sp.to);
  const st = await partyStatement(s.organizationId, kind, id, p.from, p.to);
  const all = await partyStatement(s.organizationId, kind, id, "1900-01-01", todayPK());
  const open = await openDocuments(db, s.organizationId, kind === "customer" ? "sale" : "purchase", id);
  const opening = await db.query.openingBalances.findFirst({ where: and(eq(schema.openingBalances.entityId, id), eq(schema.openingBalances.status, "posted")) });
  const prices = kind === "customer" ? await db.execute<{ id: string; product: string; variant: string; unit: string; rate: string }>(sql`
    select cp.id, pr.name product, v.name variant, u.name unit, cp.rate from customer_prices cp join product_variants v on v.id=cp.variant_id join products pr on pr.id=v.product_id join units u on u.id=cp.unit_id where cp.customer_id=${id} order by pr.name`) : [];
  const manage = s.permissions.has(kind === "customer" ? "customers.manage" : "suppliers.manage");
  const balance = all.closing;
  const statementQs = new URLSearchParams({ period: p.key, from: p.from, to: p.to }).toString();
  const cust = party as typeof schema.customers.$inferSelect;
  const sign = await signOff(s.organizationId);
  const waText = `${party.name}, your balance with ${sign.split(",")[0]} as of ${formatDate(todayPK())} is ${formatMoney(balance)} (${balanceLabel(balance, kind)}). — ${sign}`;

  return (
    <div className="space-y-4">
      <PageHeader title={party.name} crumbs={[{ href: c.base, label: c.title }, { label: party.code }]}
        description={<span className="flex flex-wrap items-center gap-2">{party.code}<StatusBadge status={party.status} />{[party.phone, party.city].filter(Boolean).join(" · ")}</span>}
        actions={<>
          {kind === "customer" && s.permissions.has("sales.create") && party.status === "active" && <ButtonLink href="/pos"><ShoppingCart className="size-4" />New bill</ButtonLink>}
          {kind === "supplier" && s.permissions.has("purchases.create") && <ButtonLink href={`/purchases/new?supplier=${id}`}><PackagePlus className="size-4" />New purchase</ButtonLink>}
          {kind === "customer" && s.permissions.has("payments.receive") && <ButtonLink variant="secondary" href={`/payments/new?kind=receipt&party=${id}`}><HandCoins className="size-4" />Receive</ButtonLink>}
          {kind === "supplier" && s.permissions.has("payments.pay") && <ButtonLink variant="secondary" href={`/payments/new?kind=supplier_payment&party=${id}`}><Banknote className="size-4" />Pay</ButtonLink>}
          {manage && <ButtonLink variant="secondary" href={`${c.base}/${id}/edit`}><Pencil className="size-4" />Edit</ButtonLink>}
        </>} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Current balance</p>
          <p className="num mt-1 text-2xl font-bold"><Money value={balance} /></p>
          <Badge tone={D(balance).gt(0) ? "warning" : D(balance).lt(0) ? "success" : "neutral"}>{balanceLabel(balance, kind)}</Badge>
          {kind === "customer" && cust.creditLimit && <p className="mt-2 text-xs text-muted">Credit limit {formatMoney(cust.creditLimit)}{D(balance).gt(cust.creditLimit) && <span className="text-danger"> · exceeded</span>}</p>}
          <p className="mt-2 text-xs text-muted">{open.length} unpaid bill(s) · {formatMoney(open.reduce((a, o) => a.plus(o.outstanding), D(0)))} left to pay</p>
          {(party.whatsapp || party.phone) && <a className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:underline" href={waLink(party.whatsapp || party.phone, waText)} target="_blank" rel="noopener noreferrer">Send balance on WhatsApp</a>}
        </div>
        <Card title="Profile" className="lg:col-span-2">
          <DL items={[
            ...(kind === "customer" ? [["Farm / business", cust.farmName] as [string, string | null]] : []),
            ["Contact person", party.contactPerson], ["Phone", [party.phone, party.phone2].filter(Boolean).join(", ")], ["WhatsApp", party.whatsapp], ["Email", party.email],
            ["Address", [party.address, party.city].filter(Boolean).join(", ")], ["Days to pay", party.paymentTermsDays != null ? `${party.paymentTermsDays} days` : null],
            ["Old balance", opening ? `${formatMoney(opening.amount)} on ${formatDate(opening.date)} (${({ receivable: "he had to pay", payable: "you had to pay", advance: "paid in advance" } as Record<string, string>)[opening.direction] ?? opening.direction})` : "None recorded"], ["Notes", party.notes],
          ]} />
          {!opening && manage && (
            <details className="mt-3 rounded-lg border border-dashed border-line p-3">
              <summary className="cursor-pointer text-sm font-semibold text-primary">Record opening balance</summary>
              <ActionForm action={openingAction.bind(null, kind, id)} submitLabel="Save old balance" className="mt-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Amount (Rs)" required><Input name="amount" type="number" min="0.01" step="0.01" required /></Field>
                  <Field label="Type"><Select name="direction"><option value="due">{kind === "customer" ? "Customer owes us" : "We owe supplier"}</option><option value="advance">Paid in advance</option></Select></Field>
                  <Field label="As of"><Input name="date" type="date" defaultValue={todayPK()} max={todayPK()} required /></Field>
                </div>
              </ActionForm>
            </details>
          )}
        </Card>
      </div>

      <div className="card overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">Account statement</h2>
          <div className="flex gap-2">
            <a className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-semibold hover:bg-slate-50" href={`/api/pdf/${kind}-statement/${id}?${statementQs}&size=A4`} target="_blank" rel="noopener"><FileText className="size-3.5" />PDF</a>
          </div>
        </header>
        <FilterBar search={false} period defaultPeriod="12m" />
        <Table>
          <thead><tr><th className="th">Date</th><th className="th">Reference</th><th className="th">Type</th><th className="th">Note</th><th className="th text-right">{kind === "customer" ? "Bill (+)" : "Paid (-)"}</th><th className="th text-right">{kind === "customer" ? "Paid (-)" : "Purchase (+)"}</th><th className="th text-right">Balance</th></tr></thead>
          <tbody>
            <tr className="bg-slate-50 font-semibold"><td className="td num">{formatDate(p.from)}</td><td className="td" /><td className="td">Old balance</td><td className="td text-muted">Old balance</td><td className="td" /><td className="td" /><td className="td text-right"><Money value={st.opening} /></td></tr>
            {st.lines.map((l, i) => (
              <tr key={i} className="hover:bg-slate-50">
                <td className="td num whitespace-nowrap">{formatDate(l.date)}</td>
                <td className="td">{l.href ? <Link className="link" href={l.href}>{l.reference || "—"}</Link> : l.reference || "—"}</td>
                <td className="td whitespace-nowrap">{l.type}</td><td className="td max-w-xs truncate text-muted">{l.narration}</td>
                <td className="td text-right">{D(l.debit).gt(0) && <Money value={l.debit} />}</td>
                <td className="td text-right">{D(l.credit).gt(0) && <Money value={l.credit} />}</td>
                <td className="td text-right font-medium"><Money value={l.balance} /></td>
              </tr>
            ))}
            {st.lines.length === 0 && <tr><td className="td text-center text-muted" colSpan={7}>No transactions in this period.</td></tr>}
          </tbody>
          <tfoot><tr className="font-bold"><td className="td" colSpan={4}>Final balance ({st.closingLabel})</td><td className="td text-right"><Money value={st.totalDebit} /></td><td className="td text-right"><Money value={st.totalCredit} /></td><td className="td text-right"><Money value={st.closing} /></td></tr></tfoot>
        </Table>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Unpaid bills" padded={false}>
          {open.length === 0 ? <p className="p-4 text-sm text-muted">No unpaid bills.</p> : (
            <Table><thead><tr><th className="th">Bill</th><th className="th">Date</th><th className="th text-right">Total</th><th className="th text-right">Unpaid</th></tr></thead>
              <tbody>{open.map((o) => <tr key={o.id}><td className="td"><Link className="link" href={`${c.docBase}/${o.id}`}>{o.number}</Link></td><td className="td num">{formatDate(o.date)}</td><td className="td text-right"><Money value={o.total} /></td><td className="td text-right font-semibold"><Money value={o.outstanding} /></td></tr>)}</tbody></Table>
          )}
        </Card>
        {kind === "customer" && (
          <Card title="Special rates for customers" padded={false}>
            {prices.length === 0 ? <p className="px-4 pt-4 text-sm text-muted">No special rates. The normal rate is used.</p> : (
              <Table><thead><tr><th className="th">Medicine</th><th className="th">Unit</th><th className="th text-right">Rate</th><th className="th" /></tr></thead>
                <tbody>{prices.map((r) => <tr key={r.id}><td className="td">{r.product} <span className="text-muted">{r.variant}</span></td><td className="td">{r.unit}</td><td className="td text-right"><Money value={r.rate} /></td>
                  <td className="td text-right">{s.permissions.has("products.manage") && <ConfirmButton label="Remove" confirmText="Remove this customer price? The default rate will apply to future sales." action={removeCustomerPriceAction.bind(null, r.id)} />}</td></tr>)}</tbody></Table>
            )}
            {s.permissions.has("products.manage") && <div className="p-4"><CustomerPriceForm customerId={id} action={setCustomerPriceAction} /></div>}
          </Card>
        )}
      </div>
    </div>
  );
}

