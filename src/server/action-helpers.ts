import "server-only";
import { headers } from "next/headers";
import { ZodError } from "zod";
import { AppError, type ActionResult } from "@/lib/errors";
import type { Permission } from "@/lib/permissions";
import { assertUser, type SessionUser } from "./auth";
import type { Ctx } from "./core/context";
import { getAccess } from "./saas/access";

export async function ctxFromSession(s: SessionUser): Promise<Ctx> {
  const h = await headers();
  return { organizationId: s.organizationId, branchId: s.branchId, userId: s.userId, permissions: s.permissions, ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || undefined };
}

/** Wrap a server action body: authenticates, builds the domain context and turns errors into a safe result. */
export async function runAction<T>(perms: Permission[], fn: (ctx: Ctx, session: SessionUser) => Promise<T>, message?: string, opts: { allowReadOnly?: boolean } = {}): Promise<ActionResult<T>> {
  try {
    const s = await assertUser(...perms);
    if (!opts.allowReadOnly) {
      // A business whose subscription has ended (or is paused) can view and download, but not add or change.
      const access = await getAccess(s.organizationId);
      if (access.mode === "readonly") throw new AppError(access.message ?? "This account is read-only.");
    }
    const ctx = await ctxFromSession(s);
    const data = await fn(ctx, s);
    return { ok: true, data, message };
  } catch (e) {
    return toActionError(e);
  }
}

export function toActionError(e: unknown): { ok: false; error: string; fieldErrors?: Record<string, string[]> } {
  if (e instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of e.issues) {
      const k = i.path.join(".");
      (fieldErrors[k] ??= []).push(i.message);
    }
    const first = e.issues[0];
    return { ok: false, error: first ? `${first.path.length ? first.path.join(".") + ": " : ""}${first.message}` : "Invalid input.", fieldErrors };
  }
  if (e instanceof AppError) return { ok: false, error: e.message };
  const pg = e as { code?: string; cause?: { code?: string } };
  const code = pg?.code ?? pg?.cause?.code;
  if (code === "23505") return { ok: false, error: "This record already exists (duplicate value)." };
  if (code === "40001" || code === "40P01") return { ok: false, error: "Another user changed this data at the same moment. Please try again." };
  console.error("[action] unexpected error", e instanceof Error ? e.message : "unknown");
  return { ok: false, error: "Something went wrong. No changes were saved." };
}

/** Convert FormData into a plain object; empty strings are preserved so Zod can decide. */
export function formToObject(fd: FormData): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("$ACTION")) continue;
    if (typeof v !== "string") continue;
    if (v === "on") o[k] = true;
    else o[k] = v;
  }
  return o;
}
