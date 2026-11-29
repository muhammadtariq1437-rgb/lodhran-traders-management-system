import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { schema } from "@/db";
import { settingsSchema, type AppSettings } from "@/lib/settings-schema";

export async function getSettings(tx: DbOrTx, organizationId: string): Promise<AppSettings> {
  const row = await tx.query.settings.findFirst({ where: eq(schema.settings.organizationId, organizationId) });
  return settingsSchema.parse(row?.data ?? {});
}
