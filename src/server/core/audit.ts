import type { DbOrTx } from "@/db";
import { schema } from "@/db";
import type { Ctx } from "./context";

export async function audit(tx: DbOrTx, ctx: Ctx, e: {
  action: string; entity: string; entityId?: string | null; reference?: string | null; reason?: string | null;
  oldValues?: unknown; newValues?: unknown;
}) {
  await tx.insert(schema.auditLogs).values({
    organizationId: ctx.organizationId, userId: ctx.userId, action: e.action, entity: e.entity, entityId: e.entityId ?? null,
    reference: e.reference ?? null, reason: e.reason ?? null, oldValues: e.oldValues ?? null, newValues: e.newValues ?? null, ip: ctx.ip ?? null,
  });
}
