import { FileSpreadsheet } from "lucide-react";
import { requireUser } from "@/server/auth";
import { IMPORT_KINDS } from "@/server/imports";
import { Card, PageHeader } from "@/components/ui";
import { ImportClient } from "./import-client";

export const metadata = { title: "Import / download" };
const EXPORTS = [["products", "Medicines & packings"], ["customers", "Customers & balances"], ["suppliers", "Suppliers & balances"], ["sales", "Bills (period)"], ["purchases", "Purchases (period)"], ["payments", "Money received & paid (period)"], ["expenses", "Expenses (period)"], ["stock", "Stock by batch"], ["movements", "Stock in / out (period)"], ["stock-valuation", "Stock value"], ["receivables", "Customer dues by days"], ["payables", "Supplier dues by days"], ["trial-balance", "Trial balance (for accountant) (for accountant) (for accountant)"], ["journal", "All entries (period)"]];
export default async function Page() {
  const s = await requireUser("data.import");
  return (
    <div className="space-y-4">
      <PageHeader title="Import / download" crumbs={[{ label: "Administration" }, { label: "Import / download" }]} description="You see a preview before anything is saved." />
      <Card title="Import from Excel / CSV"><ImportClient kinds={Object.entries(IMPORT_KINDS).map(([key, v]) => ({ key, label: v.label }))} /></Card>
      {s.permissions.has("data.export") && (
        <Card title="Download as PDF">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {EXPORTS.map(([k, l]) => <a key={k} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-slate-50" href={`/api/pdf/report/${k}?period=12m`} target="_blank" rel="noopener"><FileSpreadsheet className="size-4 text-primary" />{l}</a>)}
          </div>
          <p className="mt-2 text-xs text-muted">These PDFs cover the last 12 months. Use the filters on each page for other dates.</p>
        </Card>
      )}
    </div>
  );
}
