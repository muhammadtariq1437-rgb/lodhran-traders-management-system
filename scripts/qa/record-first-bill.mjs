// Records the first real bill being entered (start fresh → rates & stock → bill).
// Usage: NARR=<manifest.json> OWNER_PASS=... node scripts/qa/record-first-bill.mjs <outdir>
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";

const OUT = process.argv[2] || "/tmp/video";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || "http://localhost:3000";
const W = 1280, H = 720;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--lang=en-GB"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } }, deviceScaleFactor: 1, locale: "en-GB", timezoneId: "Asia/Karachi" });

// Caption bar, step badge and a visible cursor on every page.
await ctx.addInitScript(() => {
  const install = () => {
    if (document.getElementById("__cap") && document.getElementById("__cur")) return;
    document.getElementById("__cap")?.remove(); document.getElementById("__cur")?.remove(); document.getElementById("__step")?.remove();
    const st = document.getElementById("__capstyle") || document.createElement("style"); st.id = "__capstyle";
    st.textContent = `#__cap{position:fixed;inset:auto;top:auto;right:auto;margin:0;border:0;overflow:visible;left:50%;bottom:22px;transform:translateX(-50%);max-width:1000px;z-index:2147483647;background:rgba(15,23,42,.93);color:#fff;font:600 21px/1.35 Inter,system-ui,sans-serif;padding:12px 22px;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center;transition:opacity .25s;pointer-events:none}
#__cap small{display:block;font-weight:500;font-size:15px;color:#c7d2fe;margin-top:3px}
#__step{position:fixed;top:44px;right:14px;z-index:2147483647;background:#4f46e5;color:#fff;font:700 14px Inter,system-ui,sans-serif;padding:6px 12px;border-radius:999px;pointer-events:none;box-shadow:0 4px 12px rgba(79,70,229,.4)}
#__cur{position:fixed;inset:auto;right:auto;bottom:auto;padding:0;overflow:visible;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(250,204,21,.45);border:2px solid #f59e0b;z-index:2147483647;pointer-events:none;transition:transform .12s}
#__cur.down{transform:scale(.6);background:rgba(245,158,11,.8)}
.__hl{outline:4px solid #f59e0b !important;outline-offset:3px !important;border-radius:10px;transition:outline .2s}`;
    document.head.appendChild(st);
    const c = document.createElement("div"); c.id = "__cap"; c.setAttribute("popover", "manual"); c.style.opacity = "0"; document.body.appendChild(c);
    const s = document.createElement("div"); s.id = "__step"; s.style.display = "none"; document.body.appendChild(s);
    const k = document.createElement("div"); k.id = "__cur"; k.setAttribute("popover", "manual"); document.body.appendChild(k);
    try { c.showPopover(); k.showPopover(); } catch {}
    const last = JSON.parse(sessionStorage.getItem("__cur") || "[640,360]");
    k.style.left = last[0] + "px"; k.style.top = last[1] + "px";
    addEventListener("mousemove", (e) => { install(); const k = document.getElementById("__cur"); if (document.querySelector("dialog[open]") && !window.__raisedFor) { window.__raisedFor = 1; window.__raise(); } if (!document.querySelector("dialog[open]")) window.__raisedFor = 0; k.style.left = e.clientX + "px"; k.style.top = e.clientY + "px"; sessionStorage.setItem("__cur", JSON.stringify([e.clientX, e.clientY])); }, true);
    addEventListener("mousedown", () => k.classList.add("down"), true);
    addEventListener("mouseup", () => k.classList.remove("down"), true);
    const prev = JSON.parse(sessionStorage.getItem("__capstate") || "null");
    if (prev) window.__cap(prev.t, prev.sub, prev.step);
  };
  window.__raise = () => { for (const id of ["__cap", "__cur"]) { const el = document.getElementById(id); if (!el) continue; try { if (el.matches(":popover-open")) el.hidePopover(); el.showPopover(); } catch {} } };
  window.__cap = (t, sub, step) => {
    install();
    const c = document.getElementById("__cap"); if (!c) return;
    sessionStorage.setItem("__capstate", JSON.stringify({ t, sub, step }));
    // Modal dialogs live in the browser's top layer; keep caption and cursor above them.
    window.__raise();
    if (!t) { c.style.opacity = "0"; return; }
    c.innerHTML = (step ? `<span style="display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#a5b4fc;margin-bottom:2px">${step}</span>` : "") + t + (sub ? `<small>${sub}</small>` : ""); c.style.opacity = "1";
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
});

const page = await ctx.newPage();
const T0 = Date.now();
// Optional voice-over: NARR=<manifest.json> makes each caption wait for its voice clip and logs when it starts.
const NARR = process.env.NARR ? JSON.parse(readFileSync(process.env.NARR, "utf8")) : {};
const timeline = [];
function narrate(key) { const n = NARR[key]; if (!n) return 0; timeline.push({ at: (Date.now() - T0) / 1000, file: n.file, dur: n.dur }); return n.dur * 1000 + 200; }
process.on("unhandledRejection", async (e) => { console.error(e); await page.screenshot({ path: OUT + "/error.png" }).catch(() => {}); process.exit(1); });
const wait = (ms) => page.waitForTimeout(ms);
let STEP = "";
async function cap(t, sub = "", ms = 2600) {
  await page.evaluate(([t, sub, step]) => window.__cap?.(t, sub, step), [t, sub, STEP]).catch(() => {});
  await wait(Math.max(ms, narrate(t)));
}
async function point(loc, { click = true, hl = true, pause = 300 } = {}) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error("no box for " + loc);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  if (hl) await loc.evaluate((el) => el.classList.add("__hl")).catch(() => {});
  await wait(pause);
  if (hl) await loc.evaluate((el) => el.classList.remove("__hl")).catch(() => {});
  if (click) await loc.click();
}
async function setDate(loc, iso) { await point(loc); await loc.fill(iso); await wait(700); }
async function type(loc, text, delay = 45) {
  await point(loc);
  await loc.fill("");
  await loc.pressSequentially(text, { delay });
  await wait(300);
}
const field = (label, scope = page) => scope.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).locator("xpath=descendant-or-self::*[self::input or self::select or self::textarea]").first();
async function pickOption(scope, comboLoc, text, optionRe) {
  await type(comboLoc, text, 110);
  const opt = page.getByRole("option", { name: optionRe }).first();
  await opt.waitFor();
  await wait(500);
  await point(opt);
  await wait(500);
}
async function choose(sel, labelOrIndex) {
  await point(sel);
  await wait(250);
  if (typeof labelOrIndex === "number") await sel.selectOption({ index: labelOrIndex }); else await sel.selectOption({ label: labelOrIndex });
  await page.keyboard.press("Escape").catch(() => {});
  await wait(600);
}
async function smoothScroll(y, ms = 1400) {
  await page.evaluate(([y, ms]) => new Promise((r) => { const s = scrollY, t0 = performance.now(); const f = (t) => { const p = Math.min(1, (t - t0) / ms); scrollTo(0, s + (y - s) * (0.5 - Math.cos(Math.PI * p) / 2)); p < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }), [y, ms]);
}
async function showPdf(url, title, capT = "", capSub = "") {
  const res = await page.request.get(BASE + url);
  const pdf = `${OUT}/doc.pdf`; writeFileSync(pdf, await res.body());
  execFileSync("pdftoppm", ["-png", "-r", "110", "-f", "1", "-l", "1", pdf, `${OUT}/doc`]);
  const png = readFileSync(`${OUT}/doc-1.png`).toString("base64");
  const back = page.url();
  await page.setContent(`<html><body style="margin:0;background:#525659;display:flex;flex-direction:column;align-items:center;font-family:Inter,system-ui"><div style="color:#fff;padding:10px;font-weight:600">${title}</div><img src="data:image/png;base64,${png}" style="width:820px;box-shadow:0 6px 24px rgba(0,0,0,.5);margin-bottom:140px"><div style="position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:1000px;background:rgba(15,23,42,.93);color:#fff;font:600 21px/1.35 Inter,system-ui,sans-serif;padding:12px 22px;border-radius:14px;text-align:center">${capT}<small style="display:block;font-weight:500;font-size:15px;color:#c7d2fe;margin-top:3px">${capSub}</small></div></body></html>`);
  return back;
}
const nav = (label) => page.locator("aside nav").getByRole("link", { name: label, exact: true }).first();

// ---------- 1. Log in ----------
STEP = "Log in";
await page.goto(BASE + "/login");
await cap("Entering your first real bill", "", 600);
await type(page.locator("#username"), "owner");
await type(page.locator("#password"), process.env.OWNER_PASS, 30);
await point(page.locator("form button"));
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 });
await page.waitForLoadState("networkidle");

// ---------- 2. Start fresh ----------
STEP = "Step 1 · Remove demo data";
await page.goto(BASE + "/settings/backup"); await page.waitForLoadState("networkidle");
await cap("Remove all demo data — once only", "More options → Backup & demo", 400);
await page.locator("#sf-confirm").scrollIntoViewIfNeeded();
await type(page.locator("#sf-confirm"), "START FRESH", 60);
await point(page.getByRole("button", { name: /start fresh/i }));
await page.waitForURL(BASE + "/", { timeout: 60000 }); await page.waitForLoadState("networkidle"); await wait(600);
await cap("Everything is now zero. The DEMO banner is gone.", "", 400);

// ---------- 3. Rates & stock ----------
async function setRate(name, packing, sale, buy, batch) {
  await page.goto(BASE + "/products?q=" + encodeURIComponent(name)); await page.waitForLoadState("networkidle");
  await point(page.getByRole("row", { name: new RegExp(name) }).getByRole("button", { name: /Set rate/ }));
  const dlg = page.getByRole("dialog"); await dlg.waitFor(); await wait(300);
  await choose(dlg.locator("#qm-unit"), "Can");
  await type(dlg.locator("#qm-pack"), packing);
  await type(dlg.locator("#qm-sale"), sale);
  await type(dlg.locator("#qm-buy"), buy);
  await type(dlg.locator("#qm-qty"), "8");
  await type(dlg.locator("#qm-batch"), batch);
  await setDate(dlg.locator("#qm-sdate"), "2026-11-26");
  await point(dlg.getByRole("button", { name: "Save", exact: true }));
  await page.getByText("Medicine saved").first().waitFor(); await wait(500);
}
STEP = "Step 2 · Set rate and stock";
await point(nav("Medicines & rates"));
await page.waitForURL(/\/products/); await page.waitForLoadState("networkidle");
await cap("Set the rate and stock for Immuno Shield", "Sold as Can · 5 Ltr · sale 21,500 · purchase 18,773 · 8 cans", 300);
await setRate("IMMUNO SHIELD", "5 Ltr", "21500", "18773", "9403261102");
await cap("Now the same for Bonivin", "Sale 15,000 · purchase 11,798 · 8 cans", 300);
await setRate("BONIVIN", "5 Ltr", "15000", "11798", "9405261105");
await cap("Both medicines now have rates and 8 cans in stock", "", 600);

// ---------- 4. The bill ----------
STEP = "Step 3 · Make the bill";
await point(nav("New bill"));
await page.waitForURL(/\/pos/); await page.waitForLoadState("networkidle");
await cap("New customer? Press the person button next to Customer", "", 300);
await point(page.getByRole("button", { name: "New customer" }));
let dlg = page.getByRole("dialog"); await dlg.waitFor();
await type(field("Name", dlg), "Ch. Tahir sb");
await point(dlg.getByRole("button", { name: /Create/ }));
await dlg.waitFor({ state: "hidden" }); await wait(500);
await cap("Set the bill date", "", 200);
await setDate(page.locator("#pos-date"), "2026-11-26");
const med = page.getByPlaceholder("Type medicine name…");
const qtyAt = (i) => page.locator("xpath=//label[starts-with(normalize-space(.),'Quantity')]/following-sibling::input").nth(i);
await cap("Add Immuno Shield: 8 cans, then pick the batch", "", 200);
await pickOption(page, med.nth(0), "IMMUNO", /IMMUNO SHIELD/);
await type(qtyAt(0), "8");
await choose(page.locator("#batch-0"), 1);
await cap("Add Bonivin: 8 cans and its batch", "", 200);
await point(page.getByRole("button", { name: /Add another medicine/ }));
await pickOption(page, med.nth(1), "BONIVIN", /BONIVIN/);
await type(qtyAt(1), "8");
await choose(page.locator("#batch-1"), 1);
await cap("He pays later, so choose Credit", "", 200);
await point(page.getByRole("radio", { name: /^Credit/ }));
await cap("Write the note on the bill: Rent Paid", "", 200);
await point(page.locator("summary", { hasText: "More details" }));
await type(page.locator("#pos-narr"), "Rent Paid");
await smoothScroll(0, 400);
await cap("Total 292,000. Press Save bill", "", 300);
await point(page.getByRole("button", { name: /Save bill/ }));
dlg = page.getByRole("dialog", { name: /Bill saved/ }); await dlg.waitFor(); await wait(400);
await cap("Bill saved. Ch. Tahir sb now has 292,000 to pay", "", 300);
const pdfHref = await dlg.getByRole("link", { name: /Print A4/ }).getAttribute("href");
await point(dlg.getByRole("link", { name: /Print A4/ }), { click: false });

STEP = "Step 4 · Print";
await showPdf(pdfHref, "Bill PDF", "The bill is ready to print or send on WhatsApp", "");
await wait(narrate("The bill is ready to print or send on WhatsApp"));
await smoothScroll(400, 1500); await wait(800);
await page.goto(BASE + "/"); await page.waitForLoadState("networkidle");
STEP = "";
await cap("Done. Enter tomorrow's bills the same way.", "", 600);
await ctx.close();
writeFileSync(OUT + "/timeline.json", JSON.stringify(timeline, null, 1));
await browser.close();
console.log("done");
