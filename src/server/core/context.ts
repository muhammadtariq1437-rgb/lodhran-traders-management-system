import type { Permission } from "@/lib/permissions";
import { PermissionError } from "@/lib/errors";

/** Everything a domain service needs to know about the caller. Built from the session (or by tests/seeds). */
export type Ctx = {
  organizationId: string;
  branchId: string;
  userId: string | null;
  permissions: Set<Permission>;
  ip?: string;
};

export function requirePerm(ctx: Ctx, ...perms: Permission[]) {
  for (const p of perms) if (!ctx.permissions.has(p)) throw new PermissionError();
}
export const has = (ctx: Ctx, p: Permission) => ctx.permissions.has(p);
