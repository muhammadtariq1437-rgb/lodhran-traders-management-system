import { NextResponse } from "next/server";
import { getSession } from "@/server/auth";
import { IMPORT_KINDS, templateXlsx, type ImportKind } from "@/server/imports";

export async function GET(req: Request) {
  const s = await getSession();
  if (!s || !s.permissions.has("data.import")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const kind = new URL(req.url).searchParams.get("kind") as ImportKind;
  if (!kind || !(kind in IMPORT_KINDS)) return NextResponse.json({ error: "Unknown template" }, { status: 404 });
  const buf = await templateXlsx(kind);
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="template-${kind}.xlsx"` } });
}
