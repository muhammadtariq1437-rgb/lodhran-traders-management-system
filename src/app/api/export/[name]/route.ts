import { NextResponse } from "next/server";
import { db } from "@/db";
import { getSession } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { getDataset } from "@/server/reports/datasets";
import { toXlsx } from "@/server/reports/excel";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/core/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!s.permissions.has("data.export")) return NextResponse.json({ error: "Export permission required" }, { status: 403 });
  const { name } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  try {
    const { title, result, subtitle } = await getDataset(s, name, sp);
    const settings = await getSettings(db, s.organizationId);
    const buf = await toXlsx(title, subtitle, result, settings.business.name);
    await audit(db, { organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions }, { action: "export", entity: "report", reference: name, newValues: { rows: result.rows.length, filters: sp } });
    return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.xlsx"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "FORBIDDEN" ? 403 : 400 });
    console.error("[export] failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
