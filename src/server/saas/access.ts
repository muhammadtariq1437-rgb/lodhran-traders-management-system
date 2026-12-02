import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayPK } from "@/lib/dates";
import { accessFor, type Access } from "@/lib/access";

export type { Access };

/** Works out what a business may do from its subscription. No row = full access. */
export async function getAccess(organizationId: string, today = todayPK()): Promise<Access> {
  const sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, organizationId) });
  return accessFor(sub ?? null, today);
}
