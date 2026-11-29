import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { db } from "@/db";
import { setupOrganization } from "@/server/master/setup";
import { ALL_PERMISSIONS, DEFAULT_ROLES, type Permission } from "@/lib/permissions";
import type { Ctx } from "@/server/core/context";
import { clearAccountCache } from "@/server/accounting/ledger";

export async function resetDatabase() {
  const url = process.env.DATABASE_URL!;
  const c = postgres(url, { max: 1, onnotice: () => {} });
  await c.unsafe("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await migrate(drizzle(c), { migrationsFolder: "./drizzle" });
  await c.end();
  clearAccountCache();
}

export async function freshOrg(name = "Test Org") {
  const { org, branch } = await db.transaction((tx) => setupOrganization(tx, { name }));
  const owner: Ctx = { organizationId: org.id, branchId: branch.id, userId: null, permissions: new Set(ALL_PERMISSIONS) };
  const roleCtx = (key: string): Ctx => ({ ...owner, permissions: new Set(DEFAULT_ROLES.find((r) => r.key === key)!.permissions as Permission[]) });
  return { org, branch, owner, roleCtx };
}
