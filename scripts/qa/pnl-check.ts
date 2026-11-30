import "dotenv/config";
import { db } from "../../src/db";
import { profitAndLoss } from "../../src/server/reports/pnl";
import { ALL_PERMISSIONS } from "../../src/lib/permissions";
import { resolvePeriod } from "../../src/lib/dates";
(async () => {
  const org = await db.query.organizations.findFirst(); const br = await db.query.branches.findFirst();
  const ctx = { organizationId: org!.id, branchId: br!.id, userId: null, permissions: new Set(ALL_PERMISSIONS) } as never;
  for (const k of ["month", "last_month", "3m"]) { const p = resolvePeriod(k); const r = await profitAndLoss(ctx, p.from, p.to); console.log(k, p.from, p.to, "netSales", r.netSales, "cogs", r.cogs, "gross", r.grossProfit, "opex", r.operatingExpenses, "losses", r.inventoryLosses, "NET", r.netProfit, r.netMargin + "%"); }
  process.exit(0);
})();
