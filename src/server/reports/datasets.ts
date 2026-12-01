import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PermissionError } from "@/lib/errors";
import { resolvePeriod, todayPK } from "@/lib/dates";
import { isUuid, likePattern } from "@/lib/paging";
import { m } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import type { SessionUser } from "../auth";
import { accountId } from "../accounting/ledger";
import { canRun, findReport, type ReportResult } from "./registry";
import { partyStatement } from "./statements";
import { cashBook } from "./cashbook";

type Sp = Record<string, string | undefined>;
type Dataset = { title: string; perms: Permission[]; run: (s: SessionUser, sp: Sp) => Promise<ReportResult> };
const per = (sp: Sp, def = "month") => resolvePeriod(sp.period ?? def, sp.from, sp.to);

/** Exportable list datasets (same filters as the on-screen lists). Restricted fields only for permitted users. */
const LISTS: Record<string, Dataset> = {
  sales: { title: "Bills", perms: ["sales.view"], run: async (s, sp) => {
    const p = per(sp); const q = sp.q?.trim();
    const rows = await db.execute<Record<string, string>>(sql`select sa.number, sa.date::text, c.name customer, sa.sale_type, sa.gross_total::text gross, (sa.line_discount_total+sa.invoice_discount)::text discount, sa.tax::text tax, sa.total::text total, sa.paid::text paid, sa.previous_balance::text previous_balance, sa.grand_balance::text grand_balance, sa.status
      from sales sa join customers c on c.id=sa.customer_id where sa.organization_id=${s.organizationId} and sa.date between ${p.from} and ${p.to} ${q ? sql`and (sa.number ilike ${likePattern(q)} or c.name ilike ${likePattern(q)})` : sql``}
      ${sp.status ? sql`and sa.status=${sp.status}` : sql``} ${sp.type ? sql`and sa.sale_type=${sp.type}` : sql``} order by sa.date, sa.number`);
    return { columns: [{ key: "number", label: "Bill" }, { key: "date", label: "Date", type: "date" }, { key: "customer", label: "Customer" }, { key: "sale_type", label: "Type" }, { key: "gross", label: "Total", type: "money" }, { key: "discount", label: "Discount", type: "money" }, { key: "tax", label: "Tax", type: "money" }, { key: "total", label: "Total", type: "money" }, { key: "paid", label: "Paid", type: "money" }, { key: "previous_balance", label: "Prev. balance", type: "money" }, { key: "grand_balance", label: "Total balance", type: "money" }, { key: "status", label: "Status" }], rows };
  } },
  purchases: { title: "Purchase bills", perms: ["purchases.view", "costs.view"], run: async (s, sp) => {
    const p = per(sp);
    const rows = await db.execute<Record<string, string>>(sql`select pu.number, pu.date::text, sp.name supplier, pu.supplier_invoice_no, pu.payment_type, pu.subtotal::text subtotal, pu.freight::text freight, pu.total::text total, pu.paid::text paid, pu.status
      from purchases pu join suppliers sp on sp.id=pu.supplier_id where pu.organization_id=${s.organizationId} and pu.date between ${p.from} and ${p.to} order by pu.date, pu.number`);
    return { columns: [{ key: "number", label: "Purchase" }, { key: "date", label: "Date", type: "date" }, { key: "supplier", label: "Supplier" }, { key: "supplier_invoice_no", label: "Supplier inv." }, { key: "payment_type", label: "Type" }, { key: "subtotal", label: "Subtotal", type: "money" }, { key: "freight", label: "Freight", type: "money" }, { key: "total", label: "Total", type: "money" }, { key: "paid", label: "Paid", type: "money" }, { key: "status", label: "Status" }], rows };
  } },
  customers: { title: "Customers", perms: ["customers.view"], run: (s) => partyList(s, "customer") },
  suppliers: { title: "Suppliers", perms: ["suppliers.view"], run: (s) => partyList(s, "supplier") },
  products: { title: "Medicines & packings", perms: ["products.view"], run: async (s) => {
    const cost = s.permissions.has("costs.view");
    const rows = await db.execute<Record<string, string>>(sql`select p.code, p.name, v.name variant, v.sku, v.barcode, u.name base_unit, v.default_sale_rate::text sale_rate, v.minimum_sale_rate::text min_rate, ${cost ? sql`v.default_purchase_rate::text` : sql`null`} purchase_rate, v.reorder_level::text reorder, p.status, case when p.requires_configuration then 'yes' else '' end requires_configuration
      from products p left join product_variants v on v.product_id=p.id left join units u on u.id=v.base_unit_id where p.organization_id=${s.organizationId} order by p.name, v.name`);
    return { columns: [{ key: "code", label: "Code" }, { key: "name", label: "Medicine" }, { key: "variant", label: "Packing" }, { key: "sku", label: "Code" }, { key: "barcode", label: "Barcode" }, { key: "base_unit", label: "Base unit" }, { key: "sale_rate", label: "Sale rate", type: "money" }, { key: "min_rate", label: "Min rate", type: "money" }, ...(cost ? [{ key: "purchase_rate", label: "Purchase rate", type: "money" as const }] : []), { key: "reorder", label: "Low stock alert at" }, { key: "status", label: "Status" }, { key: "requires_configuration", label: "Needs configuration" }], rows };
  } },
  payments: { title: "Money received & paid", perms: ["payments.view"], run: async (s, sp) => {
    const p = per(sp);
    const rows = await db.execute<Record<string, string>>(sql`select pm.number, pm.date::text, pm.kind, coalesce(c.name, su.name) party, pm.method, ma.name account, pm.reference, pm.amount::text amount, pm.status
      from payments pm left join customers c on c.id=pm.party_id and pm.party_type='customer' left join suppliers su on su.id=pm.party_id and pm.party_type='supplier' join money_accounts ma on ma.id=pm.money_account_id
      where pm.organization_id=${s.organizationId} and pm.date between ${p.from} and ${p.to} ${sp.kind ? sql`and pm.kind=${sp.kind}` : sql``} order by pm.date, pm.number`);
    return { columns: [{ key: "number", label: "Number" }, { key: "date", label: "Date", type: "date" }, { key: "kind", label: "Type" }, { key: "party", label: "Customer / supplier" }, { key: "method", label: "Method" }, { key: "account", label: "Account" }, { key: "reference", label: "Reference" }, { key: "amount", label: "Amount", type: "money" }, { key: "status", label: "Status" }], rows };
  } },
  expenses: { title: "Expenses", perms: ["expenses.view"], run: async (s, sp) => {
    const p = per(sp);
    const rows = await db.execute<Record<string, string>>(sql`select e.number, e.date::text, c.name category, e.description, e.payee, ma.name account, e.amount::text amount, e.status from expenses e join expense_categories c on c.id=e.category_id join money_accounts ma on ma.id=e.money_account_id
      where e.organization_id=${s.organizationId} and e.date between ${p.from} and ${p.to} ${isUuid(sp.category) ? sql`and e.category_id=${sp.category}` : sql``} order by e.date, e.number`);
    return { columns: [{ key: "number", label: "Number" }, { key: "date", label: "Date", type: "date" }, { key: "category", label: "Category" }, { key: "description", label: "Description" }, { key: "payee", label: "Paid to" }, { key: "account", label: "Paid from" }, { key: "amount", label: "Amount", type: "money" }, { key: "status", label: "Status" }], rows,
      totals: { amount: m(rows.filter((r) => r.status === "posted").reduce((a, r) => a + Number(r.amount), 0)) } };
  } },
  stock: { title: "Stock by batch", perms: ["inventory.view"], run: async (s) => {
    const cost = s.permissions.has("costs.view"); const today = todayPK();
    const rows = await db.execute<Record<string, string>>(sql`select pr.name product, v.name variant, b.batch_no, b.expiry_date::text expiry, b.available_qty::text qty, u.name unit, ${cost ? sql`b.unit_cost::text` : sql`null`} unit_cost, coalesce(b.sale_rate, v.default_sale_rate)::text sale_rate,
      case when b.expiry_date < ${today} then 'expired' else b.status end status from batches b join product_variants v on v.id=b.variant_id join products pr on pr.id=v.product_id join units u on u.id=v.base_unit_id
      where b.organization_id=${s.organizationId} and b.available_qty <> 0 and b.status in ('active','quarantined') order by pr.name, b.expiry_date`);
    return { columns: [{ key: "product", label: "Medicine" }, { key: "variant", label: "Packing" }, { key: "batch_no", label: "Batch" }, { key: "expiry", label: "Expiry", type: "date" }, { key: "qty", label: "Qty", type: "qty" }, { key: "unit", label: "Unit" }, ...(cost ? [{ key: "unit_cost", label: "Buying cost per unit", type: "money" as const }] : []), { key: "sale_rate", label: "Sale rate", type: "money" }, { key: "status", label: "Status" }], rows };
  } },
  movements: { title: "Stock in / out", perms: ["inventory.view"], run: async (s, sp) => {
    const p = per(sp);
    const rows = await db.execute<Record<string, string>>(sql`select m.date::text, m.type, pr.name || ' — ' || v.name product, b.batch_no, m.quantity::text qty, m.reason from stock_movements m join product_variants v on v.id=m.variant_id join products pr on pr.id=v.product_id left join batches b on b.id=m.batch_id
      where m.organization_id=${s.organizationId} and m.date between ${p.from} and ${p.to} order by m.date, m.created_at`);
    return { columns: [{ key: "date", label: "Date", type: "date" }, { key: "type", label: "Type" }, { key: "product", label: "Medicine" }, { key: "batch_no", label: "Batch" }, { key: "qty", label: "Qty", type: "qty" }, { key: "reason", label: "Reason" }], rows };
  } },
  statement: { title: "Party statement", perms: [], run: async (s, sp) => {
    const kind = sp.kind === "supplier" ? "supplier" : "customer";
    if (!s.permissions.has(kind === "customer" ? "customers.view" : "suppliers.view")) throw new PermissionError();
    if (!isUuid(sp.id)) throw new PermissionError("Invalid party.");
    const p = per(sp, "12m");
    const st = await partyStatement(s.organizationId, kind, sp.id, p.from, p.to);
    return { columns: [{ key: "date", label: "Date", type: "date" }, { key: "reference", label: "Reference" }, { key: "type", label: "Type" }, { key: "narration", label: "Note" }, { key: "debit", label: "Debit", type: "money" }, { key: "credit", label: "Credit", type: "money" }, { key: "balance", label: "Balance", type: "money" }],
      rows: [{ date: p.from, reference: "", type: "Old balance", narration: `${st.party.name} — balance brought forward`, debit: "", credit: "", balance: st.opening }, ...st.lines], totals: { debit: st.totalDebit, credit: st.totalCredit, balance: st.closing } };
  } },
  cashbook: { title: "Cash / bank book", perms: ["accounts.view"], run: async (s, sp) => {
    if (!isUuid(sp.account)) throw new PermissionError("Invalid account.");
    const p = per(sp);
    const b = await cashBook(s.organizationId, sp.account, p.from, p.to);
    return { columns: [{ key: "date", label: "Date", type: "date" }, { key: "reference", label: "Reference" }, { key: "type", label: "Type" }, { key: "narration", label: "Note" }, { key: "inflow", label: "In", type: "money" }, { key: "outflow", label: "Out", type: "money" }, { key: "balance", label: "Balance", type: "money" }],
      rows: [{ date: p.from, reference: "", type: "Old balance", narration: b.account.name, inflow: "", outflow: "", balance: b.opening }, ...b.lines], totals: { inflow: b.totalIn, outflow: b.totalOut, balance: b.closing } };
  } },
};

async function partyList(s: SessionUser, kind: "customer" | "supplier"): Promise<ReportResult> {
  const acc = await accountId(db, s.organizationId, kind === "customer" ? "AR" : "AP");
  const sign = kind === "customer" ? sql`jl.debit - jl.credit` : sql`jl.credit - jl.debit`;
  const rows = await db.execute<Record<string, string>>(sql`select p.code, p.name, p.phone, p.whatsapp, p.email, p.city, p.address, p.payment_terms_days::text terms, p.status,
    coalesce((select sum(${sign}) from journal_lines jl where jl.account_id=${acc} and jl.party_type=${kind} and jl.party_id=p.id),0)::text balance
    from ${sql.raw(kind === "customer" ? "customers" : "suppliers")} p where p.organization_id=${s.organizationId} order by p.name`);
  return { columns: [{ key: "code", label: "Code" }, { key: "name", label: "Name" }, { key: "phone", label: "Phone" }, { key: "whatsapp", label: "WhatsApp" }, { key: "email", label: "Email" }, { key: "city", label: "City" }, { key: "address", label: "Address" }, { key: "terms", label: "Terms (days)" }, { key: "status", label: "Status" }, { key: "balance", label: "Balance", type: "money" }], rows };
}

/** Resolve a dataset by name: list exports first, then registry reports. Enforces permissions server-side. */
export async function getDataset(s: SessionUser, name: string, sp: Sp): Promise<{ title: string; result: ReportResult; subtitle?: string }> {
  const list = LISTS[name];
  if (list) {
    if (!list.perms.every((p) => s.permissions.has(p))) throw new PermissionError();
    const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
    return { title: list.title, result: await list.run(s, sp), subtitle: ["customers", "suppliers", "products", "stock"].includes(name) ? `As of ${todayPK()}` : `${p.from} to ${p.to}` };
  }
  const rep = findReport(name);
  if (!rep || !canRun(s, rep)) throw new PermissionError();
  const p = resolvePeriod(sp.period ?? "month", sp.from, sp.to);
  const asOf = sp.asOf && /^\d{4}-\d{2}-\d{2}$/.test(sp.asOf) ? sp.asOf : todayPK();
  return { title: rep.title, result: await rep.run(s, { from: p.from, to: p.to, q: sp.q, party: sp.party, asOf }), subtitle: rep.period ? `${p.from} to ${p.to}` : `As of ${asOf}` };
}
