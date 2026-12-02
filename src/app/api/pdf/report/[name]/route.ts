import { NextResponse } from "next/server";
import { getBrandAssets } from "@/server/saas/branding";
import { say } from "@/lib/words";
import { db } from "@/db";
import { getSession } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { getDataset } from "@/server/reports/datasets";
import { renderPdf } from "@/server/pdf/document";
import { AppError } from "@/lib/errors";
import { formatDate } from "@/lib/dates";
import { formatMoney, formatQty } from "@/lib/money";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { name } = await params;
  const url = new URL(req.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  try {
    const { title, result, subtitle } = await getDataset(s, name, sp);
    const settings = await getSettings(db, s.organizationId);
    const fmt = (v: unknown, t?: string) => v === null || v === undefined || v === "" ? "" : t === "money" ? formatMoney(String(v), { currency: false }) : t === "qty" ? formatQty(String(v)) : t === "date" ? formatDate(String(v)) : String(v);
    const wide = result.columns.length > 7;
    const buf = await renderPdf({
      title, subtitle, size: "A4", orientation: wide ? "landscape" : "portrait",
      columns: result.columns.map((c) => ({ key: c.key, label: c.label, width: c.type === "money" ? 12 : c.type === "date" ? 10 : c.type === "qty" ? 9 : 16, align: c.type === "money" || c.type === "qty" || c.type === "pct" ? "right" : "left" })),
      rows: result.rows.map((r) => Object.fromEntries(result.columns.map((c) => [c.key, ["status", "type", "sale_type", "payment_type", "kind", "method", "settlement", "disposition", "account_type"].includes(c.key) && typeof r[c.key] === "string" ? say(String(r[c.key])) : fmt(r[c.key], c.type)]))),
      totals: result.totals ? Object.entries(result.totals).map(([k, v]) => ({ label: `Total ${result.columns.find((c) => c.key === k)?.label ?? k}`, value: formatMoney(v), strong: true })) : undefined,
      notes: [`Generated ${new Date().toLocaleString("en-GB", { timeZone: "Asia/Karachi" })} by ${s.name}.`, ...(result.notes ?? [])],
    }, settings, await getBrandAssets(s.organizationId));
    return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}.pdf"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "FORBIDDEN" ? 403 : 400 });
    console.error("[report-pdf] failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "PDF failed" }, { status: 500 });
  }
}
