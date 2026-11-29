import { chromium } from "@playwright/test";
const [user, pass, width, ...paths] = process.argv.slice(2);
const base = process.env.BASE || "http://localhost:3000";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: Number(width), height: 900 } });
await page.goto(base + "/login"); await page.fill("#username", user); await page.fill("#password", pass);
await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("form button")]);
for (const p of paths) {
  await page.goto(base + p, { waitUntil: "networkidle" });
  const r = await page.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      const b = el.getBoundingClientRect();
      if (b.right > cw + 1 && b.width > 0) {
        let scrollParent = el.parentElement, clipped = false;
        while (scrollParent) { const s = getComputedStyle(scrollParent); if (["auto", "scroll", "hidden"].includes(s.overflowX)) { clipped = true; break; } scrollParent = scrollParent.parentElement; }
        if (!clipped) offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(b.right)}`);
      }
    }
    return { sw: document.documentElement.scrollWidth, cw, offenders: offenders.slice(0, 4) };
  });
  console.log(p, r.sw, r.cw, r.sw > r.cw + 1 ? JSON.stringify(r.offenders) : "ok");
}
await browser.close();
