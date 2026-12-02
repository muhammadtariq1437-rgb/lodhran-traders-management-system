import { chromium } from "@playwright/test";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await b.newPage(); const base=process.env.BASE||"http://localhost:3000";
await page.goto(base+"/login"); await page.fill("#username","owner"); await page.fill("#password","Owner-Demo-2026");
await Promise.all([page.waitForURL(u=>!u.pathname.startsWith("/login")), page.click("form button")]);
const pages=["/products","/sales","/customers","/suppliers","/purchases","/payments","/expenses","/inventory","/inventory/movements","/inventory/alerts","/settings/data","/reports"];
await page.goto(base+"/accounts"); const acc = await page.$$eval("a[href^='/accounts/']", a=>a.map(x=>x.getAttribute("href")));
const cust = (await (await page.goto(base+"/customers"), page.$$eval("a[href^='/customers/']", a=>a.map(x=>x.getAttribute("href")).filter(h=>!h.includes("new")))))[0];
pages.push(acc[0], cust);
const hrefs=new Set();
for (const p of pages){ await page.goto(base+p); (await page.$$eval("a", a=>a.map(x=>x.getAttribute("href")||""))).filter(h=>h.includes("/api/pdf")||h.includes("/api/export")).forEach(h=>hrefs.add(h)); }
for (const h of hrefs){ const r=await page.request.get(base+h); console.log(r.status(), (r.headers()["content-type"]||"").slice(0,20), h); }
await b.close();
