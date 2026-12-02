import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPasswordPlain, passwordProblems } from "../master/password";

/** Creates or (with reset) re-keys a platform admin. Used by the deploy script from environment variables. */
export async function ensurePlatformAdmin(username: string, name: string, password: string, reset = false) {
  const probs = passwordProblems(password); if (probs.length) throw new Error(`Platform admin password needs ${probs.join(" and ")}.`);
  const existing = await db.query.platformAdmins.findFirst({ where: sql`lower(${schema.platformAdmins.username}) = ${username.toLowerCase()}` });
  if (existing && !reset) return "exists";
  if (existing) { await db.update(schema.platformAdmins).set({ passwordHash: await hashPasswordPlain(password), active: true }).where(eq(schema.platformAdmins.id, existing.id)); return "reset"; }
  await db.insert(schema.platformAdmins).values({ username, name, passwordHash: await hashPasswordPlain(password) });
  return "created";
}

