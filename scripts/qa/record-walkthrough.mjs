// Records a captioned walkthrough of the daily workflow.
// Usage: OWNER_PASS=... node scripts/qa/record-walkthrough.mjs <outdir>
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
function narrate(key) { const n = NARR[key]; if (!n) return 0; timeline.push({ at: (Date.now() - T0) / 1000, file: n.file, dur: n.dur }); return n.dur * 1000 + 450; }
process.on("unhandledRejection", async (e) => { console.error(e); await page.screenshot({ path: OUT + "/error.png" }).catch(() => {}); process.exit(1); });
const wait = (ms) => page.waitForTimeout(ms);
let STEP = "";
async function cap(t, sub = "", ms = 2600) {
  await page.evaluate(([t, sub, step]) => window.__cap?.(t, sub, step), [t, sub, STEP]).catch(() => {});
  await wait(Math.max(ms, narrate(t)));
}
async function point(loc, { click = true, hl = true, pause = 500 } = {}) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error("no box for " + loc);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 22 });
  if (hl) await loc.evaluate((el) => el.classList.add("__hl")).catch(() => {});
  await wait(pause);
  if (hl) await loc.evaluate((el) => el.classList.remove("__hl")).catch(() => {});
  if (click) await loc.click();
}
async function setDate(loc, iso) { await point(loc); await loc.fill(iso); await wait(700); }
async function type(loc, text, delay = 85) {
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

// ---------- 1. Login ----------
STEP = "Step 1 of 10 · Log in";
await page.goto(BASE + "/login");
await cap("Welcome to Lodhran Traders", "This video shows the daily work, one step at a time", 3500);
await cap("Type your username and password, then press Sign in", "", 1500);
await type(page.locator("#username"), "owner");
await type(page.locator("#password"), process.env.OWNER_PASS, 70);
await point(page.locator("form button"));
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 });
await page.waitForLoadState("networkidle");

// ---------- 2. Dashboard ----------
STEP = "Step 2 of 10 · Dashboard";
await cap("This is the Dashboard — your home screen", "The four big buttons at the top are the things you do every day", 3500);
const tiles = page.locator('section[aria-label="What do you want to do?"] a');
const tileText = ["New bill — sell medicines to a customer", "Add medicine — name, rate and stock", "Add stock — medicines bought from a supplier", "Receive payment — money a customer pays you"];
for (let i = 0; i < 4; i++) { await point(tiles.nth(i), { click: false, pause: 400 }); await cap(tileText[i], "", 1900); }
await smoothScroll(340);
await cap("Here you see sales, money to receive from customers, and money to pay to suppliers", "", 3800);
await smoothScroll(600);
await cap("Final profit = profit on sales minus expenses", "Profit on sales = what you sold for minus what those medicines cost you", 4200);
await smoothScroll(0);
await cap("The menu on the left has the same daily items. Rarely used items are under “More options”.", "", 3500);
await point(page.locator("aside nav details summary").first(), { click: false });
await wait(800);

// ---------- 3. Set a rate on an existing medicine ----------
STEP = "Step 3 of 10 · Set a medicine rate";
await point(nav("Medicines & rates"));
await page.waitForURL(/\/products/); await page.waitForLoadState("networkidle");
await cap("Medicines & rates: every medicine with its sale rate and stock", "Medicines showing “no rate” cannot be billed yet", 3800);
const search = page.getByPlaceholder("Search medicine name…");
await type(search, "ADICAN", 120);
await page.keyboard.press("Enter");
await page.waitForLoadState("networkidle"); await wait(1200);
await cap("Press “Set rate” next to the medicine", "", 1800);
await point(page.getByRole("row", { name: /ADICAN/ }).getByRole("button", { name: /Set rate/ }));
let dlg = page.getByRole("dialog");
await dlg.waitFor(); await wait(600);
await cap("Choose how it is sold, write the packing and the rates", "", 1500);
await choose(dlg.locator("#qm-unit"), "Bottle");
await type(dlg.locator("#qm-pack"), "1 litre");
await type(dlg.locator("#qm-sale"), "1250");
await type(dlg.locator("#qm-buy"), "1000");
await cap("If the medicine is already in your shop, write how many and the batch", "Batch and expiry are printed on the bottle", 2200);
await type(dlg.locator("#qm-qty"), "30");
await type(dlg.locator("#qm-batch"), "AD-2401");
await setDate(dlg.locator("#qm-exp"), "2027-12-31");
await cap("Press Save", "", 1000);
await point(dlg.getByRole("button", { name: "Save", exact: true }));
await page.getByText("Medicine saved").first().waitFor(); await wait(1500);
await cap("Done! ADICAN now has a rate and 30 bottles in stock — ready to sell", "", 3500);

// ---------- 4. Add a brand-new medicine ----------
STEP = "Step 4 of 10 · Add a new medicine";
await cap("A medicine that is not in the list? Press “Add medicine”", "", 2200);
await point(page.getByRole("button", { name: /Add medicine/ }).first());
dlg = page.getByRole("dialog"); await dlg.waitFor(); await wait(500);
await type(dlg.locator("#qm-name"), "VITA PLUS");
await choose(dlg.locator("#qm-unit"), "Packet");
await type(dlg.locator("#qm-pack"), "500 g");
await type(dlg.locator("#qm-sale"), "850");
await type(dlg.locator("#qm-buy"), "650");
await type(dlg.locator("#qm-qty"), "40");
await type(dlg.locator("#qm-batch"), "VP-101");
await setDate(dlg.locator("#qm-exp"), "2027-06-30");
await point(dlg.getByRole("button", { name: "Save", exact: true }));
await page.getByText("Medicine saved").first().waitFor(); await wait(800);
await type(search, "VITA", 120); await page.keyboard.press("Enter");
await page.waitForLoadState("networkidle"); await wait(1000);
await cap("VITA PLUS is added with its rate and 40 packets in stock", "", 3200);

// ---------- 5. Add a customer ----------
STEP = "Step 5 of 10 · Add a customer";
await point(nav("Customers"));
await page.waitForURL(/\/customers/); await page.waitForLoadState("networkidle");
await cap("Customers: every farm and how much money you will receive from them", "", 2600);
await point(page.getByRole("link", { name: /New customer/ }));
await page.waitForURL(/customers\/new/); await page.waitForLoadState("networkidle");
await cap("Write the customer name and phone. Everything else is optional.", "", 2000);
await type(page.locator("#name"), "Haji Akram Poultry Farm");
await type(page.locator("#phone"), "0300-1234567");
await type(page.locator("#city"), "Lodhran");
await point(page.getByRole("button", { name: /Create customer/ }));
await page.waitForURL(/customers\/[0-9a-f-]{36}/); await page.waitForLoadState("networkidle");
await cap("Customer saved. From here you can make a bill or receive a payment.", "", 3200);

// ---------- 6. Make a bill ----------
STEP = "Step 6 of 10 · Make a bill";
await point(nav("New bill"));
await page.waitForURL(/\/pos/); await page.waitForLoadState("networkidle");
await cap("New bill: 1 customer · 2 medicine & quantity · 3 batch · 4 Save", "", 3200);
await pickOption(page, page.locator("#pos-customer"), "Haji", /Haji Akram/);
await cap("Type the medicine name and pick it", "The rate fills in by itself", 1800);
const med = page.getByPlaceholder("Type medicine name…");
await pickOption(page, med.nth(0), "ADICAN", /ADICAN/);
await wait(800);
const qty0 = page.locator("xpath=//label[starts-with(normalize-space(.),'Quantity')]/following-sibling::input").nth(0);
await type(qty0, "5");
await cap("Choose the batch the bottles come from", "Expired batches are hidden — they can never be sold", 2000);
await choose(page.locator("#batch-0"), 1);
await cap("Need another medicine? Press “Add another medicine”", "", 1800);
await point(page.getByRole("button", { name: /Add another medicine/ }));
await wait(500);
await pickOption(page, med.nth(1), "VITA", /VITA PLUS/);
await wait(800);
const qty1 = page.locator("xpath=//label[starts-with(normalize-space(.),'Quantity')]/following-sibling::input").nth(1);
await type(qty1, "10");
await choose(page.locator("#batch-1"), 1);
await cap("How is the customer paying? Here he pays part now, the rest stays on his account", "", 2400);
await point(page.getByRole("radio", { name: /Part paid/i }));
await type(field("Amount paid now"), "8000");
await smoothScroll(0, 600);
await cap("Check the total on the right, then press Save bill", "", 2400);
await point(page.getByRole("button", { name: /Save bill/ }));
dlg = page.getByRole("dialog", { name: /Bill saved/ });
await dlg.waitFor(); await wait(800);
await cap("Bill saved! Stock, customer balance and cash are all updated", "Now print it or send it on WhatsApp", 3500);
const pdfHref = await dlg.getByRole("link", { name: /Print A4/ }).getAttribute("href");
await point(dlg.getByRole("link", { name: /Print A4/ }), { click: false });

// ---------- 7. Print / PDF ----------
STEP = "Step 7 of 10 · Print or WhatsApp";
await cap("“Print A4” opens the bill as a PDF", "", 1500);
const posUrl = await showPdf(pdfHref, "Bill PDF — print it or save it", "This is the printed bill with your logo and stamp", "The old balance and the total balance are shown at the bottom");
await wait(Math.max(0, narrate("This is the printed bill with your logo and stamp") - 7500));
await wait(2500);
await smoothScroll(500, 2500); await wait(2500);
const billId = pdfHref.split("/").pop().split("?")[0];
await page.goto(`${BASE}/sales/${billId}#share`); await page.waitForLoadState("networkidle");
await cap("On the bill page, the WhatsApp button sends the bill to the customer", "", 2400);
const wa = page.locator("#share").getByText(/WhatsApp/).first();
if (await wa.count()) await point(wa, { click: false, pause: 1500 });
await wait(1500);

// ---------- 8. Receive payment ----------
STEP = "Step 8 of 10 · Receive a payment";
await point(nav("Dashboard"));
await page.waitForURL(BASE + "/"); await page.waitForLoadState("networkidle");
await cap("When a customer brings money, press “Receive payment”", "", 2200);
await point(page.locator('section[aria-label="What do you want to do?"] a', { hasText: "Receive payment" }));
await page.waitForURL(/payments\/new/); await page.waitForLoadState("networkidle");
await pickOption(page, page.getByRole("combobox").first(), "Haji", /Haji Akram/);
await wait(800);
await type(field("Amount (Rs)"), "5000");
await cap("Write the amount and press Save money received", "The customer's balance goes down by itself", 2400);
await point(page.getByRole("button", { name: /Save money received/ }));
await page.waitForURL((u) => !u.pathname.endsWith("/new"), { timeout: 30000 }); await page.waitForLoadState("networkidle");
await cap("Money saved. The payment slip is ready to print", "", 3000);

// ---------- 9. Add stock (purchase) ----------
STEP = "Step 9 of 10 · Add stock from a supplier";
await point(nav("Add stock (purchase)"));
await page.waitForURL(/purchases\/new/); await page.waitForLoadState("networkidle");
await cap("When medicines arrive from the supplier, enter his bill here", "", 2600);
await pickOption(page, page.getByRole("combobox").first(), "Supplier", /Supplier/);
await pickOption(page, page.getByRole("combobox").nth(1), "ADICAN", /ADICAN/);
await wait(800);
await type(field("Quantity"), "20");
await type(field("Buying rate (Rs)"), "1000");
await type(field("Batch no."), "AD-2402");
await setDate(field("Expiry"), "2028-03-31");
await cap("Paying later? Choose Credit — it is added to the money you have to pay this supplier", "", 2400);
await point(page.getByRole("radio", { name: /credit/i }));
await point(page.getByRole("button", { name: /Save purchase/ }));
await page.getByText(/Stock added ·/).waitFor({ timeout: 30000 }); await wait(500);
await cap("Stock added: ADICAN now has 20 more bottles in batch AD-2402", "", 3200);

// ---------- 10. Expense and reports ----------
STEP = "Step 10 of 10 · Expenses & reports";
await point(nav("Expenses"));
await page.waitForURL(/\/expenses/); await page.waitForLoadState("networkidle");
await point(page.getByRole("link", { name: /Record expense/ }).first());
await page.waitForURL(/expenses\/new/); await page.waitForLoadState("networkidle");
await cap("Shop costs like electricity or rent go in Expenses", "", 2200);
await choose(field("Category"), "Utilities");
await type(field("Description"), "Shop electricity bill");
await type(field("Amount (Rs)"), "2500");
await point(page.getByRole("button", { name: /Record expense/ }));
await page.waitForURL((u) => /expenses\/[0-9a-f-]{36}/.test(u.pathname), { timeout: 30000 }); await page.waitForLoadState("networkidle");
await cap("Expense saved. It is taken off your final profit.", "", 2600);
await point(nav("Reports"));
await page.waitForURL(/\/reports/); await page.waitForLoadState("networkidle");
await cap("Reports: sales, stock, customer balances, profit — each one downloads as a PDF", "", 3600);
await page.goto(BASE + "/profit-loss"); await page.waitForLoadState("networkidle");
await cap("Profit & loss for this month", "Sales − buying cost = profit on sales · minus expenses = final profit", 4200);
const pnlPdf = page.getByRole("link", { name: "PDF" }).first();
if (await pnlPdf.count()) {
  const href = await pnlPdf.getAttribute("href");
  await point(pnlPdf, { click: false });
  await showPdf(href, "Profit & loss PDF", "Press PDF to download or print any report");
  await wait(Math.max(0, narrate("Press PDF to download or print any report") - 4000));
  await wait(4000);
}
await page.goto(BASE + "/"); await page.waitForLoadState("networkidle");
STEP = "";
await cap("That's it! New bill · Add medicine · Add stock · Receive payment", "Everything else updates by itself", 5000);
await ctx.close();
writeFileSync(OUT + "/timeline.json", JSON.stringify(timeline, null, 1));
await browser.close();
console.log("done");
