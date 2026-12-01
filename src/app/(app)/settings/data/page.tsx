import { FileSpreadsheet } from "lucide-react";
import { requireUser } from "@/server/auth";
import { IMPORT_KINDS } from "@/server/imports";
import { Card, PageHeader } from "@/components/ui";
import { ImportClient } from "./import-client";

export const metadata = { title: "Import / export" };
const EXPORTS = [["products", "Medicines & variants"], ["customers", "Customers & balances"], ["suppliers", "Suppliers & balances"], ["sales", "Sales invoices (period)"], ["purchases", "Purchases (period)"], ["payments", "Receipts & payments (period)"], ["expenses", "Expenses (period)"], ["stock", "Stock by batch"], ["movements", "Stock movements (period)"], ["stock-valuation", "Stock valuation"], ["receivables", "Receivables aging"], ["payables", "Payables aging"], ["trial-balance", "Trial balance"], ["journal", "General journal (period)"]];
export default async function Page() {
  const s = await requireUser("data.import");
  return (
    <div className="space-y-4">
      <PageHeader title="Import / export" crumbs={[{ label: "Administration" }, { label: "Import / export" }]} description="Imports are previewed and validated before anything is saved. Downloads respect your role's permissions." />
      <Card title="Import from Excel / CSV"><ImportClient kinds={Object.entries(IMPORT_KINDS).map(([key, v]) => ({ key, label: v.label }))} /></Card>
      {s.permissions.has("data.export") && (
        <Card title="Download as PDF">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {EXPORTS.map(([k, l]) => <a key={k} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-slate-50" href={`/api/pdf/report/${k}?period=12m`} target="_blank" rel="noopener"><FileSpreadsheet className="size-4 text-primary" />{l}</a>)}
          </div>
          <p className="mt-2 text-xs text-muted">Period exports default to the last 12 months; use the filters on each list or report page for other ranges.</p>
        </Card>
      )}
    </div>
  );
}
