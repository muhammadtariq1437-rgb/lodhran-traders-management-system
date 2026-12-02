"use server";
import { runAction, formToObject } from "@/server/action-helpers";
import { changeOwnPassword, createUser, resetUserPassword, saveLookup, updateRolePermissions, updateSettings, updateUser } from "@/server/admin";
import { commitImport, parseUpload, previewImport, type ImportKind, IMPORT_KINDS } from "@/server/imports";
import { resetDemo, startFresh } from "@/server/demo/demo";
import { AppError } from "@/lib/errors";

const list = (v: unknown) => String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const nums = (v: unknown) => list(v).map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);

export async function saveSettingsAction(section: string, fd: FormData) {
  return runAction(["settings.manage"], async (ctx) => {
    const o = formToObject(fd);
    let patch: Record<string, unknown> = {};
    if (section === "business") patch = { business: { name: o.name, representative: o.representative, phones: list(o.phones), email: o.email ?? "", address: o.address ?? "", tagline: o.tagline ?? "", footer: o.footer ?? "", dateFormat: o.dateFormat } };
    if (section === "documents") patch = { documents: { paperSize: o.paperSize, showStamp: !!o.showStamp, showBatchOnInvoice: !!o.showBatchOnInvoice, invoiceNotes: o.invoiceNotes ?? "", terms: o.terms ?? "", numberPadding: Number(o.numberPadding) || 5,
      prefixes: Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith("prefix_")).map(([k, v]) => [k.slice(7), String(v).trim().slice(0, 8)])) } };
    if (section === "tax") patch = { tax: { enabled: !!o.enabled, label: o.label || "Tax", defaultRatePercent: Number(o.defaultRatePercent) || 0 } };
    if (section === "inventory") patch = { inventory: { expiryWarningDays: nums(o.expiryWarningDays).length ? nums(o.expiryWarningDays) : [30, 60, 90], adjustmentReasons: list(o.adjustmentReasons), allowNegativeCash: !!o.allowNegativeCash }, aging: { buckets: nums(o.agingBuckets).length ? nums(o.agingBuckets) : [30, 60, 90] } };
    await updateSettings(ctx, patch);
    return {};
  }, "Settings saved.");
}
export async function addLookupAction(kind: "unit" | "expense_category" | "payment_method", fd: FormData) {
  return runAction(["settings.manage"], async (ctx) => { const o = formToObject(fd); await saveLookup(ctx, kind, { name: String(o.name ?? ""), code: o.code ? String(o.code) : undefined, allowsFraction: !!o.allowsFraction }); return {}; }, "Added.");
}
export async function createUserAction(fd: FormData) {
  return runAction(["users.manage"], async (ctx) => { const o = formToObject(fd); return createUser(ctx, { ...o, active: true } as never); }, "User created. Share the temporary password privately.");
}
export async function updateUserAction(id: string, fd: FormData) {
  return runAction(["users.manage"], async (ctx) => { const o = formToObject(fd); await updateUser(ctx, id, { ...o, active: !!o.active } as never); return {}; }, "User updated.");
}
export async function resetPasswordAction(id: string) {
  return runAction(["users.manage"], (ctx) => resetUserPassword(ctx, id), "Temporary password generated.");
}
export async function rolePermissionsAction(roleId: string, fd: FormData) {
  return runAction(["users.manage"], async (ctx) => { await updateRolePermissions(ctx, roleId, fd.getAll("perm").map(String)); return {}; }, "Role permissions saved.");
}
export async function changePasswordAction(fd: FormData) {
  return runAction([], async (ctx) => {
    const o = formToObject(fd);
    if (o.next !== o.confirm) throw new AppError("New passwords do not match.");
    await changeOwnPassword(ctx, String(o.current ?? ""), String(o.next ?? ""));
    return {};
  }, "Password changed.", { allowReadOnly: true });
}
export async function previewImportAction(fd: FormData) {
  return runAction(["data.import"], async (ctx) => {
    const kind = String(fd.get("kind")) as ImportKind;
    if (!(kind in IMPORT_KINDS)) throw new AppError("Choose what to import.");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new AppError("Choose a file.");
    if (file.size > 3 * 1024 * 1024) throw new AppError("File too large (max 3 MB).");
    const rows = await parseUpload(file.name, Buffer.from(await file.arrayBuffer()));
    return previewImport(ctx, kind, file.name, rows);
  });
}
export async function commitImportAction(jobId: string) {
  return runAction(["data.import"], (ctx) => commitImport(ctx, jobId), "Import completed.");
}
export async function demoResetAction(confirm: string) {
  return runAction(["demo.reset"], async (ctx) => {
    if (confirm !== "RESET DEMO") throw new AppError('Type "RESET DEMO" to confirm.');
    await resetDemo(ctx);
    return {};
  }, "Demo data reset. The 39-name catalogue, users and settings were preserved.");
}
export async function startFreshAction(confirm: string) {
  return runAction(["demo.reset"], async (ctx) => {
    if (confirm !== "START FRESH") throw new AppError('Type "START FRESH" to confirm.');
    await startFresh(ctx);
    return {};
  }, "All demo data removed. You can now enter your real data.");
}
export async function uploadBrandAction(kind: "logo" | "stamp", fd: FormData) {
  return runAction(["settings.manage"], async (ctx) => {
    const { saveOrgAsset } = await import("@/server/saas/branding");
    const f = fd.get("file");
    if (!(f instanceof File)) throw new AppError("Choose a picture first.");
    await saveOrgAsset(ctx, kind === "stamp" ? "stamp" : "logo", Buffer.from(await f.arrayBuffer()));
    return {};
  }, kind === "stamp" ? "Stamp saved. It will print on new bills." : "Logo saved.");
}
export async function removeBrandAction(kind: "logo" | "stamp") {
  return runAction(["settings.manage"], async (ctx) => {
    const { removeOrgAsset } = await import("@/server/saas/branding");
    await removeOrgAsset(ctx, kind === "stamp" ? "stamp" : "logo");
    return {};
  });
}
