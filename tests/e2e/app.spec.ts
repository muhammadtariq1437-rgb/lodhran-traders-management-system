import { expect, test, type Page } from "@playwright/test";

const OWNER = { u: process.env.E2E_OWNER_USER || "owner", p: process.env.E2E_OWNER_PASS || "" };
const STAFF = { u: process.env.E2E_STAFF_USER || "staff", p: process.env.E2E_STAFF_PASS || "" };

async function login(page: Page, who: { u: string; p: string }) {
  await page.goto("/login");
  await page.fill("#username", who.u);
  await page.fill("#password", who.p);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("form button")]);
}
async function noHorizontalOverflow(page: Page) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(sw, "page should not scroll horizontally").toBeLessThanOrEqual(cw + 1);
}

test("unauthenticated users are redirected and APIs return 401", async ({ page, request }) => {
  await page.goto("/sales");
  await expect(page).toHaveURL(/\/login/);
  expect((await request.get("/api/export/sales")).status()).toBe(401);
  expect((await request.get("/api/pdf/sale/00000000-0000-0000-0000-000000000000")).status()).toBe(401);
});

test("wrong password is rejected", async ({ page }) => {
  await page.goto("/login");
  await page.fill("#username", OWNER.u);
  await page.fill("#password", "definitely-wrong");
  await page.click("form button");
  await expect(page.getByText(/Invalid username or password|Too many failed attempts/)).toBeVisible();
});

test("owner makes a walk-in cash bill: medicine, batch, save", async ({ page }) => {
  await login(page, OWNER);
  await page.goto("/pos");
  await page.getByPlaceholder("Type medicine name…").first().click();
  await page.getByPlaceholder("Type medicine name…").first().fill("Product C");
  await page.getByRole("option", { name: /Demo Poultry Product C/ }).first().click();
  const batch = page.getByLabel("Batch");
  await expect(batch).toBeVisible();
  await batch.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page.getByRole("dialog")).toContainText(/INV-\d+/);
  await expect(page.getByRole("dialog")).toContainText("Total balance");
});

test("owner adds a medicine with a rate in one step and sees it ready to sell", async ({ page }) => {
  await login(page, OWNER);
  await page.goto("/products?add=1");
  const dlg = page.getByRole("dialog");
  const name = `E2E Tonic ${Date.now()}`;
  await dlg.getByLabel("Medicine name").fill(name);
  await dlg.getByLabel(/Sale rate/).fill("650");
  await dlg.getByRole("button", { name: /Save/ }).click();
  await expect(page.getByText("Medicine saved")).toBeVisible();
  await page.goto(`/products?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("650");
});

test("no Excel buttons are shown, only PDF", async ({ page }) => {
  await login(page, OWNER);
  await page.goto("/sales");
  await expect(page.getByRole("link", { name: "PDF" })).toBeVisible();
  await expect(page.getByText("Excel", { exact: true })).toHaveCount(0);
});

test("sales staff cannot see profit, costs or exports, even by direct URL", async ({ page }) => {
  await login(page, STAFF);
  await expect(page.getByText("Profit figures are restricted")).toBeVisible();
  await page.goto("/profit-loss");
  await expect(page).toHaveURL(/forbidden/);
  await page.goto("/purchases");
  await expect(page).toHaveURL(/forbidden/);
  const exp = await page.request.get("/api/export/sales");
  expect(exp.status()).toBe(403);
  const rep = await page.request.get("/api/pdf/report/pnl");
  expect(rep.status()).toBe(403);
  await page.goto("/reports/trial-balance");
  await expect(page.getByText("Restricted")).toBeVisible();
  await page.goto("/inventory");
  await expect(page.getByText("Stock at cost")).toHaveCount(0);
});

for (const vp of [{ w: 1366, h: 768 }, { w: 1920, h: 1080 }, { w: 820, h: 1180 }, { w: 390, h: 844 }]) {
  test(`key screens fit ${vp.w}x${vp.h} without horizontal scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await login(page, OWNER);
    for (const path of ["/", "/pos", "/sales", "/customers", "/inventory", "/payments/new?kind=receipt", "/purchases/new", "/profit-loss", "/reports/receivables", "/settings"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await noHorizontalOverflow(page).catch((e) => { throw new Error(`${path}: ${e.message}`); });
    }
  });
}

test("mobile: menu opens and a customer balance can be viewed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, OWNER);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation", { name: "Main" }).last().getByRole("link", { name: "Customers", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await page.getByRole("link", { name: "Demo Poultry Farm A" }).click();
  await expect(page.getByText("Current balance")).toBeVisible();
});
