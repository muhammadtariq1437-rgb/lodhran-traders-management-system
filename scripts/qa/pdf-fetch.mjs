import { chromium } from "@playwright/test";
const [id] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext(); const page = await ctx.newPage();
await page.goto("http://localhost:3000/login"); await page.fill("#username","owner"); await page.fill("#password","Owner-Demo-2026");
await Promise.all([page.waitForURL(u=>!u.pathname.startsWith("/login")), page.click("form button")]);
for (const size of ["A4","A5"]) {
  const r = await ctx.request.get(`http://localhost:3000/api/pdf/sale/${id}?size=${size}`);
  const b = await r.body(); console.log(size, r.status(), r.headers()["content-type"], b.length);
  (await import("fs")).writeFileSync(`/tmp/inv_${size}.pdf`, b);
}
await browser.close();
