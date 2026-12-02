import { NextResponse } from "next/server";
import { getSession } from "@/server/auth";
import { getOrgAsset } from "@/server/saas/branding";

/** The signed-in business's own logo or stamp. Falls back to the product icon for the logo. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "logo" && kind !== "stamp") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const a = await getOrgAsset(s.organizationId, kind);
  if (!a) {
    if (kind === "logo") return NextResponse.redirect(new URL("/brand/product-icon.svg", _req.url));
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(a.data), { headers: { "Content-Type": a.mime, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
}
