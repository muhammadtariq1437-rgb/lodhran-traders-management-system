// Logs in and requests each path, reporting HTTP status and server error markers.
import { chromium } from "@playwright/test";
const [user, pass, ...paths] = process.argv.slice(2);
const base = process.env.BASE || "http://localhost:3000";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext(); const page = await ctx.newPage();
await page.goto(base + "/login"); await page.fill("#username", user); await page.fill("#password", pass);
await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), page.click("form button")]);
let bad = 0;
for (const p of paths) {
  const r = await ctx.request.get(base + p, { maxRedirects: 0 });
  const body = r.headers()["content-type"]?.includes("html") ? await r.text() : "";
  const err = /__next_error__|Application error: a server-side exception|Internal Server Error/.test(body) || r.status() >= 500;
  if (err || r.status() >= 400) bad++;
  console.log(String(r.status()).padEnd(4), err ? "ERROR" : "ok   ", p, r.status() >= 300 && r.status() < 400 ? "-> " + r.headers().location : "");
}
console.log("problems:", bad);
await browser.close();
