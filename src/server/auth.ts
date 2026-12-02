import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Permission } from "@/lib/permissions";
import { PermissionError } from "@/lib/errors";

export const SESSION_COOKIE = "lt_session";
const SESSION_DAYS = 7;

export type SessionUser = {
  userId: string;
  name: string;
  username: string;
  organizationId: string;
  branchId: string;
  roleKey: string;
  roleName: string;
  permissions: Set<Permission>;
  mustChangePassword: boolean;
};

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 12);
}

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

/** Throttle: max 5 failed attempts per username+IP in 15 minutes. */
export async function login(username: string, password: string): Promise<{ ok: true; mustChangePassword: boolean } | { ok: false; error: string }> {
  const ip = await clientIp();
  const key = `${username.toLowerCase()}|${ip}`;
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.loginAttempts)
    .where(and(eq(schema.loginAttempts.key, key), eq(schema.loginAttempts.success, false), gt(schema.loginAttempts.createdAt, sql`now() - interval '15 minutes'`)));
  if (count >= 5) return { ok: false, error: "Too many failed attempts. Please wait 15 minutes and try again." };

  const user = await db.query.users.findFirst({ where: sql`lower(${schema.users.username}) = ${username.toLowerCase()}` });
  // Always run a bcrypt compare to keep timing uniform.
  const valid = await bcrypt.compare(password, user?.passwordHash ?? "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  if (!user || !valid || !user.active) {
    await db.insert(schema.loginAttempts).values({ key, success: false });
    await db.insert(schema.auditLogs).values({ organizationId: user?.organizationId, userId: user?.id, action: "login_failed", entity: "user", entityId: user?.id, reference: username.slice(0, 60), ip });
    return { ok: false, error: "Invalid username or password." };
  }
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  await db.insert(schema.sessions).values({
    userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5), ip, userAgent: (h.get("user-agent") || "").slice(0, 300),
  });
  await db.insert(schema.loginAttempts).values({ key, success: true });
  await db.update(schema.users).set({ lastLoginAt: new Date(), failedLogins: 0 }).where(eq(schema.users.id, user.id));
  await db.insert(schema.auditLogs).values({ organizationId: user.organizationId, userId: user.id, action: "login", entity: "user", entityId: user.id, ip });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400,
  });
  return { ok: true, mustChangePassword: user.mustChangePassword };
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const s = await db.query.sessions.findFirst({ where: eq(schema.sessions.tokenHash, hashToken(token)) });
    await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, hashToken(token)));
    if (s) {
      const u = await db.query.users.findFirst({ where: eq(schema.users.id, s.userId) });
      await db.insert(schema.auditLogs).values({ organizationId: u?.organizationId, userId: s.userId, action: "logout", entity: "user", entityId: s.userId });
    }
  }
  jar.delete(SESSION_COOKIE);
}

export async function loadSessionByToken(token: string): Promise<SessionUser | null> {
  const rows = await db.select({
    user: schema.users, role: schema.roles, session: schema.sessions,
  }).from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(eq(schema.sessions.tokenHash, hashToken(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  const row = rows[0];
  if (!row || !row.user.active) return null;
  let branchId = row.user.branchId;
  if (!branchId) {
    const b = await db.query.branches.findFirst({ where: and(eq(schema.branches.organizationId, row.user.organizationId), eq(schema.branches.isDefault, true)) });
    branchId = b!.id;
  }
  return {
    userId: row.user.id, name: row.user.name, username: row.user.username, organizationId: row.user.organizationId, branchId,
    roleKey: row.role.key, roleName: row.role.name, permissions: new Set(row.role.permissions as Permission[]), mustChangePassword: row.user.mustChangePassword,
  };
}

export const getSession = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return loadSessionByToken(token);
});

/** For pages: redirect to login when unauthenticated; show 403 page when lacking permission. */
export async function requireUser(perm?: Permission): Promise<SessionUser> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (perm && !s.permissions.has(perm)) redirect(`/forbidden?need=${encodeURIComponent(perm)}`);
  return s;
}

/** For actions/API: throw instead of redirecting. */
export async function assertUser(...perms: Permission[]): Promise<SessionUser> {
  const s = await getSession();
  if (!s) throw new PermissionError("Your session has expired. Please sign in again.");
  for (const p of perms) if (!s.permissions.has(p)) throw new PermissionError();
  return s;
}

export const can = (s: SessionUser | null, p: Permission) => !!s && s.permissions.has(p);
