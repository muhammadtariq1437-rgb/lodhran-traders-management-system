import "server-only";
import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { AppError } from "@/lib/errors";
import { type Ctx, requirePerm } from "../core/context";
import { audit } from "../core/audit";

export type AssetKind = "logo" | "stamp";
export type Asset = { mime: string; data: Buffer };

// Built-in files used only by the first client (organizations.legacy_brand = true).
const LEGACY: Record<AssetKind, { file: string; mime: string }> = {
  logo: { file: "icon-512.png", mime: "image/png" },
  stamp: { file: "stamp.png", mime: "image/png" },
};
const fileCache = new Map<string, Buffer | null>();
function brandFile(file: string) {
  if (!fileCache.has(file)) {
    const p = path.join(process.cwd(), "public", "brand", file);
    fileCache.set(file, fs.existsSync(p) ? fs.readFileSync(p) : null);
  }
  return fileCache.get(file) ?? null;
}

/** The business's uploaded logo/stamp; else the built-in files for the original client; else none. */
export async function getOrgAsset(organizationId: string, kind: AssetKind): Promise<Asset | null> {
  const row = await db.query.orgAssets.findFirst({ where: and(eq(schema.orgAssets.organizationId, organizationId), eq(schema.orgAssets.kind, kind)) });
  if (row) return { mime: row.mime, data: Buffer.from(row.data) };
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, organizationId) });
  if (org?.legacyBrand) { const b = brandFile(LEGACY[kind].file); if (b) return { mime: LEGACY[kind].mime, data: b }; }
  return null;
}

export async function getBrandAssets(organizationId: string) {
  const [logo, stamp] = await Promise.all([getOrgAsset(organizationId, "logo"), getOrgAsset(organizationId, "stamp")]);
  return { logo: logo?.data ?? null, stamp: stamp?.data ?? null };
}

const MAX_BYTES = 500 * 1024;
/** PNG or JPEG only (PDFs cannot embed SVG). Checked by the file's own bytes, not its name. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return null;
}

export async function saveOrgAsset(ctx: Ctx, kind: AssetKind, buf: Buffer) {
  requirePerm(ctx, "settings.manage");
  if (!buf.length) throw new AppError("Choose a picture first.");
  if (buf.length > MAX_BYTES) throw new AppError("The picture is too big. Please use one under 500 KB.");
  const mime = sniffImage(buf);
  if (!mime) throw new AppError("Please upload a PNG or JPG picture.");
  await db.transaction(async (tx) => {
    await tx.insert(schema.orgAssets).values({ organizationId: ctx.organizationId, kind, mime, data: buf })
      .onConflictDoUpdate({ target: [schema.orgAssets.organizationId, schema.orgAssets.kind], set: { mime, data: buf, updatedAt: new Date() } });
    await audit(tx, ctx, { action: `${kind}_uploaded`, entity: "settings", entityId: ctx.organizationId });
  });
}

export async function removeOrgAsset(ctx: Ctx, kind: AssetKind) {
  requirePerm(ctx, "settings.manage");
  await db.transaction(async (tx) => {
    await tx.delete(schema.orgAssets).where(and(eq(schema.orgAssets.organizationId, ctx.organizationId), eq(schema.orgAssets.kind, kind)));
    await audit(tx, ctx, { action: `${kind}_removed`, entity: "settings", entityId: ctx.organizationId });
  });
}

/** "Lodhran Traders, Dr M Faheem 0304-4294952" — the sign-off used in WhatsApp messages. */
export async function signOff(organizationId: string) {
  const { getSettings } = await import("../core/settings");
  const b = (await getSettings(db, organizationId)).business;
  return [b.name, b.representative].filter(Boolean).join(", ") + (b.phones[0] ? ` ${b.phones[0]}` : "");
}
