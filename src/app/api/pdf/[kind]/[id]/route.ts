import { NextResponse } from "next/server";
import { getBrandAssets } from "@/server/saas/branding";
import { db } from "@/db";
import { getSession } from "@/server/auth";
import { getSettings } from "@/server/core/settings";
import { renderPdf } from "@/server/pdf/document";
import { expenseSpec, paymentSpec, purchaseReturnSpec, purchaseSpec, saleReturnSpec, saleSpec, statementSpec } from "@/server/pdf/builders";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/paging";
import { resolvePeriod } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Authenticated PDF generation. No public links: every request re-checks the session and permissions. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { kind, id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  const settings = await getSettings(db, s.organizationId);
  const size = (url.searchParams.get("size") === "A5" ? "A5" : url.searchParams.get("size") === "A4" ? "A4" : settings.documents.paperSize) as "A4" | "A5";
  try {
    let spec;
    switch (kind) {
      case "sale": spec = await saleSpec(s, id, size, settings); break;
      case "purchase": spec = await purchaseSpec(s, id, size, settings); break;
      case "payment": spec = await paymentSpec(s, id, size, settings); break;
      case "expense": spec = await expenseSpec(s, id, size); break;
      case "sale-return": spec = await saleReturnSpec(s, id, size, settings); break;
      case "purchase-return": spec = await purchaseReturnSpec(s, id, size); break;
      case "customer-statement":
      case "supplier-statement": {
        const p = resolvePeriod(url.searchParams.get("period") ?? "12m", url.searchParams.get("from") ?? undefined, url.searchParams.get("to") ?? undefined);
        spec = await statementSpec(s, kind === "customer-statement" ? "customer" : "supplier", id, p.from, p.to, size);
        break;
      }
      default: return NextResponse.json({ error: "Unknown document" }, { status: 404 });
    }
    const buf = await renderPdf(spec, settings, await getBrandAssets(s.organizationId));
    const name = `${(spec.number ?? spec.title).replace(/[^A-Za-z0-9-]+/g, "_")}.pdf`;
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "FORBIDDEN" ? 403 : e.code === "NOT_FOUND" ? 404 : 400 });
    console.error("[pdf] failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "PDF generation failed" }, { status: 500 });
  }
}
