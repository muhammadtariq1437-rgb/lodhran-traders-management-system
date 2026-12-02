// SaaS end-to-end: admin creates a business → its owner signs in → cannot see Dr Faheem's data →
// pause makes it read-only → payment restores it → Dr Faheem's own look is unchanged.
// Usage: BASE=... ADMIN_USER=... ADMIN_PASS=... OWNER_PASS=<Dr Faheem's> DATABASE_URL=... node scripts/qa/qa-saas.mjs <outdir>
import { chromium } from "@playwright/test";
import postgres from "postgres";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = process.argv[2] || "/tmp/qa-saas"; mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { prepare: false });
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const results = []; let page;
async function step(id, title, fn) {
  try { const note = await fn(); results.push({ id, title, ok: true, note: note ?? "" }); console.log("PASS", id, title); }
  catch (e) { await page?.screenshot({ path: `${OUT}/${id}.png`, fullPage: true }).catch(() => {}); results.push({ id, title, ok: false, note: String(e.message).split("\n")[0] }); console.log("FAIL", id, title, "→", String(e.message).split("\n")[0]); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const text = () => page.evaluate(() => document.body.innerText);

// ---- admin
let ctxA = await b.newContext({ viewport: { width: 1366, height: 900 } }); page = await ctxA.newPage();
let creds = null, orgId = null;
await step("A1", "Admin area needs its own login (business login does not open it)", async () => {
  await page.goto(BASE + "/admin"); assert(page.url().includes("/admin/login"), "not redirected to admin login");
});
await step("A2", "Admin signs in and sees Lodhran Traders in the business list", async () => {
  await page.fill("#a-user", process.env.ADMIN_USER); await page.fill("#a-pass", process.env.ADMIN_PASS);
  await Promise.all([page.waitForURL(BASE + "/admin"), page.click("form button")]); assert(/Lodhran Traders/.test(await text()), "Lodhran not listed");
  await page.screenshot({ path: `${OUT}/admin-list.png`, fullPage: true });
});
await step("A3", "Admin creates a new business (Multan Poultry Store) and gets a one-time password", async () => {
  await page.goto(BASE + "/admin/new"); await page.fill("#b-name", "Multan Poultry Store"); await page.fill("#b-owner", "Dr Aslam"); await page.fill("#b-user", "aslam");
  await page.fill("#b-phone", "0300-1112223"); await page.fill("#b-city", "Multan"); await page.selectOption("#b-cat", "empty");
  await page.click("button:has-text('Create business')"); await page.getByText("Business created").waitFor({ timeout: 20000 });
  const pre = await page.locator("pre").innerText(); const m = pre.match(/Temporary password: (\S+)/); assert(m, "no password shown"); creds = { u: "aslam", p: m[1] };
  orgId = (await sql`select id from organizations where id in (select organization_id from users where username='aslam')`)[0].id;
  await page.screenshot({ path: `${OUT}/admin-created.png` });
});

// ---- the new business owner
const ctxB = await b.newContext({ viewport: { width: 1366, height: 900 } }); page = await ctxB.newPage();
await step("B1", "New owner signs in and must choose his own password first", async () => {
  await page.goto(BASE + "/login"); await page.fill("#username", creds.u); await page.fill("#password", creds.p);
  await page.click("form button"); await page.waitForURL(/\/account/, { timeout: 20000 }); await page.locator('[name="current"]').waitFor();
  await page.fill('[name="current"]', creds.p); await page.fill('[name="next"]', "Aslam-Own-2026"); await page.fill('[name="confirm"]', "Aslam-Own-2026");
  await page.getByRole("button", { name: /Change password/ }).click(); await page.getByText(/Password changed/).first().waitFor({ timeout: 15000 });
  await page.goto(BASE + "/"); assert(!page.url().includes("/account"), "still forced to account page");
});
await step("B2", "He sees his own business name, an empty shop, and none of Dr Faheem's data", async () => {
  await page.goto(BASE + "/"); const t = await text(); assert(/MULTAN POULTRY STORE/i.test(t), "own name missing"); assert(!/Lodhran|Tahir|292,000/i.test(t), "sees Lodhran data");
  await page.goto(BASE + "/customers"); assert(!/Tahir/.test(await text()), "sees Tahir"); await page.goto(BASE + "/products"); assert(!/IMMUNO SHIELD|BONIVIN/.test(await text()), "sees Lodhran medicines");
  await page.goto(BASE + "/sales"); assert(!/INV-00001/.test(await text()), "sees Lodhran bill"); await page.screenshot({ path: `${OUT}/new-owner-dashboard.png` });
});
await step("B3", "Opening Dr Faheem's bill, customer or PDF by its address is refused", async () => {
  const sale = (await sql`select id from sales where number='INV-00001' and organization_id <> ${orgId} limit 1`)[0].id;
  const cust = (await sql`select id from customers where name='Ch. Tahir sb'`)[0].id;
  await page.goto(BASE + `/sales/${sale}`); assert(/could not be found|not found/i.test(await text()), "bill page opened");
  await page.goto(BASE + `/customers/${cust}`); assert(/could not be found|not found/i.test(await text()), "customer page opened");
  const r = await page.request.get(BASE + `/api/pdf/sale/${sale}`); assert(r.status() === 404 || r.status() === 403, `PDF returned ${r.status()}`);
  const r2 = await page.request.get(BASE + `/api/pdf/customer-statement/${cust}`); assert(r2.status() >= 400, `statement returned ${r2.status()}`);
});
await step("B4", "He can work normally: add a medicine and a customer", async () => {
  await page.goto(BASE + "/products?add=1"); const d = page.getByRole("dialog"); await d.locator("#qm-name").fill("MULTAN TONIC"); await d.locator("#qm-unit").selectOption({ label: "Bottle" }); await d.locator("#qm-sale").fill("900");
  await d.getByRole("button", { name: "Save", exact: true }).click(); await page.getByText(/Medicine saved/).waitFor({ timeout: 15000 });
  await page.goto(BASE + "/customers/new"); await page.fill("#name", "Aslam Farm One"); await page.locator("form button[type=submit]").last().click(); await page.waitForURL(/customers\/[0-9a-f-]{36}/, { timeout: 15000 });
});
await step("B5", "His logo upload works and shows only for his business", async () => {
  // 1x1 PNG
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.goto(BASE + "/settings"); await page.locator('input[aria-label="Choose logo picture"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByText(/Logo saved/).waitFor({ timeout: 15000 }); const r = await page.request.get(BASE + "/api/brand/logo"); assert(r.headers()["content-type"] === "image/png" && (await r.body()).length === png.length, "logo not served");
});

// ---- admin pauses → read-only
page = await ctxA.newPage();
await step("A4", "Admin pauses the business", async () => {
  await page.goto(BASE + `/admin/${orgId}`); await page.getByRole("button", { name: /Pause/ }).click(); const d = page.getByRole("dialog"); await d.locator("textarea, input").first().fill("Payment late");
  await d.getByRole("button", { name: /Pause account/ }).click(); await page.waitForTimeout(2000); assert((await sql`select status from subscriptions where organization_id=${orgId}`)[0].status === "suspended", "not suspended");
});
page = await ctxB.newPage();
await step("B6", "Paused shop sees a clear red notice, can still view, but cannot save", async () => {
  await page.goto(BASE + "/"); assert(/paused/i.test(await text()), "no notice"); await page.screenshot({ path: `${OUT}/readonly-banner.png` });
  await page.goto(BASE + "/customers/new"); await page.fill("#name", "Should Not Save"); await page.locator("form button[type=submit]").last().click();
  await page.getByText(/cannot add or change entries/).first().waitFor({ timeout: 15000 }); assert((await sql`select count(*)::int n from customers where name='Should Not Save'`)[0].n === 0, "saved anyway");
  await page.goto(BASE + "/sales"); const r = await page.request.get(BASE + `/api/pdf/report/customers`); assert(r.status() === 200, "cannot download while paused");
});
page = await ctxA.newPage();
await step("A5", "Admin records a JazzCash payment → shop active again until the date given", async () => {
  await page.goto(BASE + `/admin/${orgId}`); await page.getByRole("button", { name: /Make active again/ }).click(); await page.getByRole("button", { name: /Confirm|Yes|OK/ }).last().click().catch(() => {});
  await page.waitForTimeout(1500); await page.goto(BASE + `/admin/${orgId}`);
  await page.fill('[name="reference"]', "JC-778899"); await page.locator("button:has-text('Record payment')").click(); await page.waitForTimeout(2500);
  const s = (await sql`select status, paid_until::text from subscriptions where organization_id=${orgId}`)[0]; assert(s.status === "active" && s.paid_until, `status ${s.status} until ${s.paid_until}`);
  await page.screenshot({ path: `${OUT}/admin-business.png`, fullPage: true }); return `paid until ${s.paid_until}`;
});
page = await ctxB.newPage();
await step("B7", "After payment the shop can save again", async () => {
  await page.goto(BASE + "/customers/new"); await page.fill("#name", "Aslam Farm Two"); await page.locator("form button[type=submit]").last().click(); await page.waitForURL(/customers\/[0-9a-f-]{36}/, { timeout: 15000 });
});

// ---- Dr Faheem is unchanged
const ctxC = await b.newContext({ viewport: { width: 1366, height: 900 } }); page = await ctxC.newPage();
await step("C1", "Dr Faheem still sees Lodhran Traders with his logo, his data, and nothing from Multan", async () => {
  await page.goto(BASE + "/login"); await page.fill("#username", "owner"); await page.fill("#password", process.env.OWNER_PASS);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("form button")]);
  const t = await text(); assert(/LODHRAN TRADERS/i.test(t) && /292,000/.test(t), "Lodhran view changed"); assert(!/Multan|Aslam/i.test(t), "sees Multan");
  const logo = await page.request.get(BASE + "/api/brand/logo"); assert(logo.headers()["content-type"] === "image/png" && (await logo.body()).length > 1000, "Lodhran logo missing");
  await page.goto(BASE + "/customers"); assert(!/Aslam/.test(await text()), "sees Aslam customers");
  const sale = (await sql`select id from sales where number='INV-00001' and organization_id <> ${orgId}`)[0].id;
  const pdf = await page.request.get(BASE + `/api/pdf/sale/${sale}`); assert(pdf.status() === 200, "PDF broken"); await page.screenshot({ path: `${OUT}/faheem-dashboard.png` });
});
await step("C2", "Dr Faheem cannot open the admin area", async () => { await page.goto(BASE + "/admin"); assert(page.url().includes("/admin/login"), "opened admin"); });

writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
await b.close(); await sql.end();
