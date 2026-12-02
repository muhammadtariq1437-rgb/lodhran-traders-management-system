import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { addDays, todayPK } from "@/lib/dates";
import { setupOrganization, createUserTx } from "../master/setup";
import { generatePassword, hashPasswordPlain, passwordProblems } from "../master/password";

/**
 * The SaaS owner's own area (/admin). Platform admins are NOT users of any business: separate table,
 * separate cookie, and they never see a business's bills — only its account, subscription and usage.
 */
export const PLATFORM_COOKIE = "lt_admin";
const DAYS = 1;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
export type PlatformAdmin = { id: string; username: string; name: string };

async function ip() { const h = await headers(); return (h.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown"; }

export async function platformLogin(username: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const key = `admin|${username.toLowerCase()}|${await ip()}`;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.loginAttempts)
    .where(and(eq(schema.loginAttempts.key, key), eq(schema.loginAttempts.success, false), gt(schema.loginAttempts.createdAt, sql`now() - interval '15 minutes'`)));
  if (n >= 5) return { ok: false, error: "Too many failed attempts. Please wait 15 minutes." };
  const a = await db.query.platformAdmins.findFirst({ where: sql`lower(${schema.platformAdmins.username}) = ${username.toLowerCase()}` });
  const valid = await bcrypt.compare(password, a?.passwordHash ?? "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  if (!a || !valid || !a.active) { await db.insert(schema.loginAttempts).values({ key, success: false }); return { ok: false, error: "Invalid username or password." }; }
  const token = randomBytes(32).toString("base64url");
  await db.insert(schema.platformSessions).values({ adminId: a.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + DAYS * 864e5) });
  await db.insert(schema.loginAttempts).values({ key, success: true });
  await db.update(schema.platformAdmins).set({ lastLoginAt: new Date() }).where(eq(schema.platformAdmins.id, a.id));
  (await cookies()).set(PLATFORM_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: DAYS * 86400 });
  return { ok: true };
}

export async function platformLogout() {
  const jar = await cookies(); const t = jar.get(PLATFORM_COOKIE)?.value;
  if (t) await db.delete(schema.platformSessions).where(eq(schema.platformSessions.tokenHash, hash(t)));
  jar.delete(PLATFORM_COOKIE);
}

export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const t = (await cookies()).get(PLATFORM_COOKIE)?.value; if (!t) return null;
  const rows = await db.select({ a: schema.platformAdmins }).from(schema.platformSessions)
    .innerJoin(schema.platformAdmins, eq(schema.platformAdmins.id, schema.platformSessions.adminId))
    .where(and(eq(schema.platformSessions.tokenHash, hash(t)), gt(schema.platformSessions.expiresAt, new Date()))).limit(1);
  const a = rows[0]?.a; if (!a || !a.active) return null;
  return { id: a.id, username: a.username, name: a.name };
});
export async function requirePlatformAdmin() { const a = await getPlatformAdmin(); if (!a) redirect("/admin/login"); return a; }
export async function assertPlatformAdmin() { const a = await getPlatformAdmin(); if (!a) throw new AppError("Please sign in to the admin area again."); return a; }

export { ensurePlatformAdmin } from "./platform-core";

async function log(organizationId: string, admin: PlatformAdmin, action: string, reason?: string, values?: unknown) {
  await db.insert(schema.auditLogs).values({ organizationId, userId: null, action, entity: "subscription", entityId: organizationId, reference: `admin:${admin.username}`, reason: reason ?? null, newValues: (values ?? null) as never });
}

// ───────────── Businesses ─────────────
export async function listBusinesses() {
  const r = await db.execute<{
    id: string; name: string; created_at: string; plan: string | null; billing: string | null; price: string | null; status: string | null; paid_until: string | null; grace_days: number | null;
    owner: string | null; users: number; bills: number; last_bill: string | null; last_login: string | null; city: string | null; phone: string | null;
  }>(sql`
    select o.id, s2.data->'business'->>'name' as name, (o.created_at at time zone 'Asia/Karachi')::text as created_at, sub.plan, sub.billing, sub.price, sub.status, sub.paid_until::text, sub.grace_days,
      (select u.username from users u join roles r on r.id=u.role_id where u.organization_id=o.id and r.key='owner' order by u.created_at limit 1) as owner,
      (select count(*)::int from users u where u.organization_id=o.id) as users,
      (select count(*)::int from sales s where s.organization_id=o.id and s.status='posted') as bills,
      (select max(s.date)::text from sales s where s.organization_id=o.id) as last_bill,
      (select (max(u.last_login_at) at time zone 'Asia/Karachi')::text from users u where u.organization_id=o.id) as last_login,
      s2.data->'business'->>'address' as city, s2.data->'business'->'phones'->>0 as phone
    from organizations o left join subscriptions sub on sub.organization_id=o.id left join settings s2 on s2.organization_id=o.id
    order by o.created_at`);
  return [...r];
}

export const newBusinessSchema = z.object({
  businessName: z.string().trim().min(2, "Enter the business name").max(80),
  ownerName: z.string().trim().min(2, "Enter the owner's name").max(80),
  ownerUsername: z.string().trim().min(3, "Username: at least 3 characters").max(40).regex(/^[A-Za-z0-9._-]+$/, "Username: letters, numbers, dot, dash or underscore only"),
  phone: z.string().trim().max(30).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  tagline: z.string().trim().max(80).optional().default("Poultry medicines"),
  catalogue: z.enum(["starter", "empty"]).default("starter"),
  plan: z.enum(["trial", "basic", "business", "lifetime"]).default("trial"),
  billing: z.enum(["monthly", "yearly", "one_time", "free"]).default("monthly"),
  price: z.coerce.number().min(0).default(0),
  paidUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => v || null),
});

/** Sets up a complete, empty business: accounts, units, cash account, walk-in customer, optional starter
 *  medicine names, its owner login (temporary password, must be changed) and its subscription. */
export async function createBusiness(admin: PlatformAdmin, input: z.input<typeof newBusinessSchema>) {
  const d = newBusinessSchema.parse(input);
  const taken = await db.query.users.findFirst({ where: sql`lower(${schema.users.username}) = ${d.ownerUsername.toLowerCase()}` });
  if (taken) throw new AppError(`The username "${d.ownerUsername}" is already used. Choose another one.`);
  const tempPassword = generatePassword();
  const paidUntil = d.paidUntil ?? (d.plan === "trial" ? addDays(todayPK(), 14) : null);
  const org = await db.transaction(async (tx) => {
    const r = await setupOrganization(tx, {
      name: d.businessName, demo: false, catalogue: d.catalogue,
      business: { representative: d.ownerName, phones: d.phone ? [d.phone] : [], tagline: d.tagline, address: d.city },
    });
    await createUserTx(tx, r.org.id, { name: d.ownerName, username: d.ownerUsername, password: tempPassword, roleKey: "owner", mustChangePassword: true });
    await tx.insert(schema.subscriptions).values({ organizationId: r.org.id, plan: d.plan, billing: d.billing, price: String(d.price), status: "active", paidUntil, contactPhone: d.phone || null });
    return r.org;
  });
  await log(org.id, admin, "platform_business_created", undefined, { plan: d.plan, billing: d.billing, price: d.price, paidUntil });
  return { organizationId: org.id, ownerUsername: d.ownerUsername, tempPassword };
}

export async function getBusiness(id: string) {
  const all = await listBusinesses(); const b = all.find((x) => x.id === id); if (!b) throw new NotFoundError("Business not found.");
  const payments = await db.select().from(schema.subscriptionPayments).where(eq(schema.subscriptionPayments.organizationId, id)).orderBy(desc(schema.subscriptionPayments.paidOn), desc(schema.subscriptionPayments.createdAt));
  const users = await db.execute<{ id: string; name: string; username: string; role: string; active: boolean; last_login_at: string | null }>(sql`
    select u.id, u.name, u.username, r.name role, u.active, (u.last_login_at at time zone 'Asia/Karachi')::text as last_login_at from users u join roles r on r.id=u.role_id where u.organization_id=${id} order by u.created_at`);
  const history = await db.execute<{ action: string; reason: string | null; reference: string | null; created_at: string }>(sql`
    select action, reason, reference, (created_at at time zone 'Asia/Karachi')::text as created_at from audit_logs where organization_id=${id} and action like 'platform_%' order by audit_logs.created_at desc limit 30`);
  return { ...b, payments, userList: [...users], history: [...history] };
}

export const subscriptionSchema = z.object({
  plan: z.enum(["trial", "basic", "business", "lifetime", "founder"]),
  billing: z.enum(["monthly", "yearly", "one_time", "free"]),
  price: z.coerce.number().min(0),
  paidUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => v || null),
  graceDays: z.coerce.number().int().min(0).max(60).default(7),
  contactPhone: z.string().trim().max(30).optional().or(z.literal("")).transform((v) => v || null),
  notes: z.string().trim().max(500).optional().or(z.literal("")).transform((v) => v || null),
});
export async function updateSubscription(admin: PlatformAdmin, id: string, input: z.input<typeof subscriptionSchema>) {
  const d = subscriptionSchema.parse(input);
  await db.insert(schema.subscriptions).values({ organizationId: id, ...d, price: String(d.price) })
    .onConflictDoUpdate({ target: schema.subscriptions.organizationId, set: { ...d, price: String(d.price), updatedAt: new Date() } });
  await log(id, admin, "platform_subscription_changed", undefined, d);
}

export const paymentSchema = z.object({
  amount: z.coerce.number().positive("Enter the amount received"),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date"),
  method: z.enum(["jazzcash", "easypaisa", "bank", "cash"]),
  reference: z.string().trim().max(80).optional().or(z.literal("")).transform((v) => v || null),
  coversUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date this payment covers until"),
  note: z.string().trim().max(300).optional().or(z.literal("")).transform((v) => v || null),
});
/** Records money received for the subscription and moves "paid until" forward (never backward). */
export async function recordSubscriptionPayment(admin: PlatformAdmin, id: string, input: z.input<typeof paymentSchema>) {
  const d = paymentSchema.parse(input);
  await db.transaction(async (tx) => {
    const sub = await tx.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, id) });
    if (!sub) throw new NotFoundError("Subscription not found.");
    await tx.insert(schema.subscriptionPayments).values({ organizationId: id, amount: String(d.amount), paidOn: d.paidOn, method: d.method, reference: d.reference, coversUntil: d.coversUntil, note: d.note, recordedBy: admin.username });
    const next = !sub.paidUntil || d.coversUntil > sub.paidUntil ? d.coversUntil : sub.paidUntil;
    await tx.update(schema.subscriptions).set({ paidUntil: next, status: "active", plan: sub.plan === "trial" ? "basic" : sub.plan, updatedAt: new Date() }).where(eq(schema.subscriptions.organizationId, id));
  });
  await log(id, admin, "platform_payment_recorded", `Rs ${d.amount} by ${({ jazzcash: "JazzCash", easypaisa: "Easypaisa", bank: "bank transfer", cash: "cash" } as Record<string, string>)[d.method] ?? d.method}`, d);
}

export async function setBusinessStatus(admin: PlatformAdmin, id: string, status: "active" | "suspended", reason: string) {
  if (status === "suspended" && reason.trim().length < 3) throw new AppError("Write why the account is paused.");
  const r = await db.update(schema.subscriptions).set({ status, updatedAt: new Date() }).where(eq(schema.subscriptions.organizationId, id)).returning();
  if (!r.length) throw new NotFoundError("Subscription not found.");
  await log(id, admin, status === "suspended" ? "platform_paused" : "platform_reactivated", reason || undefined);
}

/** New temporary password for a business owner who forgot theirs. */
export async function resetOwnerPassword(admin: PlatformAdmin, id: string) {
  const owner = await db.execute<{ id: string; username: string }>(sql`select u.id, u.username from users u join roles r on r.id=u.role_id where u.organization_id=${id} and r.key='owner' order by u.created_at limit 1`);
  const o = [...owner][0]; if (!o) throw new NotFoundError("Owner not found.");
  const tempPassword = generatePassword();
  await db.update(schema.users).set({ passwordHash: await hashPasswordPlain(tempPassword), mustChangePassword: true, active: true }).where(eq(schema.users.id, o.id));
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, o.id));
  await log(id, admin, "platform_owner_password_reset");
  return { username: o.username, tempPassword };
}
