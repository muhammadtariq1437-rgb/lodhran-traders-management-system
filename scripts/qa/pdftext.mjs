// Saves sample PDFs (bill, statement, receipt, P&L) for wording review.
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await b.newPage(); const base = process.env.BASE || "http://localhost:3000";
await page.goto(base + "/login"); await page.fill("#username", "owner"); await page.fill("#password", process.env.OWNER_PASS);
await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("form button")]);
const first = async (list, re) => { await page.goto(base + list); return (await page.$$eval("main a", (a) => a.map((x) => x.getAttribute("href")))).find((h) => re.test(h)); };
const sale = (await first("/sales", /^\/sales\/[0-9a-f-]{36}$/)).split("/").pop();
const cust = (await first("/customers", /^\/customers\/[0-9a-f-]{36}$/)).split("/").pop();
const pay = (await first("/payments", /^\/payments\/[0-9a-f-]{36}$/)).split("/").pop();
for (const [n, u] of [["bill", `/api/pdf/sale/${sale}?size=A4`], ["statement", `/api/pdf/customer-statement/${cust}?period=12m`], ["receipt", `/api/pdf/payment/${pay}`], ["pnl", `/api/pdf/report/pnl?period=12m`], ["stock", `/api/pdf/report/stock-valuation`]]) {
  const r = await page.request.get(base + u); writeFileSync(`/tmp/pdf_${n}.pdf`, await r.body()); console.log(n, r.status());
}
await b.close();
