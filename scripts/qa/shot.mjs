// Usage: node scripts/qa/shot.mjs <user> <pass> <outdir> <width> <path...>
import { chromium } from "@playwright/test";
const [user, pass, out, width, ...paths] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(width) < 600 ? 860 : 900 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
const base = process.env.BASE || "http://localhost:3000";
await page.goto(base + "/login");
await page.fill("#username", user); await page.fill("#password", pass);
await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), page.click("form button")]);
for (const p of paths) {
  await page.goto(base + p, { waitUntil: "networkidle", timeout: 90000 });
  const name = p.replace(/[^a-z0-9]+/gi, "_") || "root";
  await page.screenshot({ path: `${out}/${name}_${width}.png`, fullPage: true });
  console.log("shot", p, page.url());
}
console.log("console errors:", errors.length ? errors.slice(0, 10) : "none");
await browser.close();
