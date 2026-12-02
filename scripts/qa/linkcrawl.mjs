// Visits every internal page reachable from the menu (as owner), records HTTP status, error screens and console errors.
import { chromium } from "@playwright/test";
const base = process.env.BASE || "http://localhost:3000";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 1366, height: 900 } });
const consoleErr = []; page.on("console", (m) => { if (m.type() === "error") consoleErr.push(`${page.url()} :: ${m.text().slice(0, 160)}`); });
page.on("pageerror", (e) => consoleErr.push(`${page.url()} :: PAGEERROR ${e.message.slice(0, 160)}`));
await page.goto(base + "/login"); await page.fill("#username", process.env.USER_NAME || "owner"); await page.fill("#password", process.env.OWNER_PASS);
await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("form button")]);
const seen = new Set(); const queue = ["/"]; const bad = []; let n = 0;
const norm = (h) => { try { const u = new URL(h, base); if (u.origin !== new URL(base).origin) return null; if (u.pathname.startsWith("/api/auth/logout")) return null; return u.pathname + u.search; } catch { return null; } };
while (queue.length && n < 400) {
  const p = queue.shift(); if (seen.has(p)) continue; seen.add(p); n++;
  if (p.startsWith("/api/")) { const r = await page.request.get(base + p); if (r.status() !== 200) bad.push(`${r.status()} ${p}`); continue; }
  const r = await page.goto(base + p, { waitUntil: "networkidle" }).catch((e) => null);
  const st = r ? r.status() : 0;
  const txt = await page.evaluate(() => document.body.innerText.slice(0, 4000)).catch(() => "");
  if (st !== 200 || /Application error|Something went wrong|Internal Server Error|This page could not be found/i.test(txt)) bad.push(`${st} ${p} ${txt.match(/Application error[^\n]*|Something went wrong[^\n]*|could not be found/i)?.[0] ?? ""}`);
  const hrefs = await page.$$eval("a[href]", (a) => a.map((x) => x.getAttribute("href"))).catch(() => []);
  for (const h of hrefs) { const q = norm(h); if (q && !seen.has(q) && !/[?&]page=\d{2,}/.test(q)) queue.push(q); }
}
console.log("visited", n); console.log("BAD:\n" + (bad.join("\n") || "none")); console.log("CONSOLE:\n" + ([...new Set(consoleErr)].join("\n") || "none"));
await b.close();
