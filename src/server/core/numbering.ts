import { sql } from "drizzle-orm";
import type { DbOrTx } from "@/db";

/**
 * Concurrency-safe document numbers. The upsert takes a row lock on (org, key), so two concurrent
 * transactions can never receive the same value; a rolled-back transaction releases its number gap-free
 * only up to Postgres semantics (rollback also rolls back the increment, so numbers stay gap-free).
 */
export async function nextNumber(tx: DbOrTx, organizationId: string, key: string, prefix: string, pad = 5): Promise<string> {
  const rows = await tx.execute<{ v: number }>(sql`
    insert into number_sequences (organization_id, key, next_value) values (${organizationId}, ${key}, 2)
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as v`);
  const v = Number(rows[0].v);
  return `${prefix}${String(v).padStart(pad, "0")}`;
}
