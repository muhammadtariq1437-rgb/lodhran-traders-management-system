// Dumps visible text of every screen (for wording review). Usage: node textdump.mjs out.txt
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 1366, height: 900 } }); const base = process.env.BASE || "http://localhost:3000";
await page.goto(base + "/login"); await page.fill("#username", "owner"); await page.fill("#password", process.env.OWNER_PASS);
await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("form button")]);
const list = ["/", "/pos", "/sales", "/sales/returns", "/products", "/products/new", "/customers", "/customers/new", "/suppliers", "/suppliers/new", "/purchases", "/purchases/new", "/purchases/returns", "/payments", "/payments/new?kind=receipt", "/payments/new?kind=supplier_payment", "/expenses", "/expenses/new", "/accounts", "/inventory", "/inventory/movements", "/inventory/adjustments", "/inventory/adjustments/new", "/inventory/alerts", "/inventory/exceptions", "/profit-loss", "/reports", "/settings", "/settings/users", "/settings/audit", "/settings/data", "/settings/backup", "/account"];
const detail = { "/sales": /^\/sales\/[0-9a-f-]{36}$/, "/customers": /^\/customers\/[0-9a-f-]{36}$/, "/suppliers": /^\/suppliers\/[0-9a-f-]{36}$/, "/purchases": /^\/purchases\/[0-9a-f-]{36}$/, "/payments": /^\/payments\/[0-9a-f-]{36}$/, "/expenses": /^\/expenses\/[0-9a-f-]{36}$/, "/accounts": /^\/accounts\/[0-9a-f-]{36}$/, "/inventory": /^\/inventory\/batches\/[0-9a-f-]{36}$/, "/products": /^\/products\/[0-9a-f-]{36}$/, "/reports": /^\/reports\/[a-z-]+$/, "/sales/returns": /^\/sales\/returns\/[0-9a-f-]{36}$/ };
let out = "";
const seen = new Set();
async function dump(p) {
  if (seen.has(p)) return; seen.add(p);
  await page.goto(base + p, { waitUntil: "networkidle" });
  const t = await page.evaluate(() => { const m = document.querySelector("main") || document.body; const opts = [...m.querySelectorAll("option")].map((o) => o.textContent); const ph = [...m.querySelectorAll("[placeholder]")].map((e) => "[ph] " + e.getAttribute("placeholder")); return m.innerText + "\n" + opts.join("\n") + "\n" + ph.join("\n"); });
  out += `\n===== ${p}\n${t}\n`;
}
for (const p of list) {
  await dump(p);
  const re = detail[p.split("?")[0]];
  if (re) {
    const hrefs = [...new Set(await page.$$eval("main a", (a) => a.map((x) => x.getAttribute("href") || "")))].filter((h) => re.test(h));
    for (const h of (p === "/reports" ? hrefs : hrefs.slice(0, 1))) await dump(h);
  }
}
// sidebar once
out += "\n===== SIDEBAR\n" + await page.evaluate(() => document.querySelector("aside")?.innerText ?? "");
writeFileSync(process.argv[2], out);
await b.close();
