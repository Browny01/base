import { expect, test } from "@playwright/test";

/** 100k database records: open, sort by a formula, filter, scroll, reload. Records timings for docs/PERFORMANCE.md. */
test("100k database records stay responsive", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Control+Comma");
  await page.getByRole("button", { name: "Data & storage" }).click();
  const t0 = Date.now();
  await page.locator(".settings-row", { hasText: "Generate a large database" }).getByRole("button", { name: "Generate" }).click();
  await expect(page.getByText("Generate test database finished")).toBeVisible({ timeout: 180_000 });
  const generateMs = Date.now() - t0;

  const measure = async (label: string, action: () => Promise<void>, ready: () => Promise<void>) => {
    const start = Date.now();
    await action();
    await ready();
    const ms = Date.now() - start;
    console.log(`[perf] ${label}: ${ms} ms`);
    return ms;
  };
  const footer = page.locator(".db-foot-cell").first();

  const open = await measure("open 100k-record table", async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("g");
    await page.keyboard.press("a");
    await page.locator(".db-home-row", { hasText: "[test] Orders" }).click();
  }, async () => { await expect(footer).toContainText("100,000 records"); });

  const sortFormula = await measure("sort by formula (Total, desc)", async () => {
    await page.locator(".db-head-btn", { hasText: "Total" }).click();
    await page.getByRole("button", { name: "Sort descending" }).click();
  }, async () => { await expect(page.locator(".db-sort-mark")).toBeVisible(); await expect(page.locator(".db-row").nth(1)).toBeVisible(); });

  const search = await measure("search titles", async () => {
    await page.getByRole("button", { name: "Search records" }).click();
    await page.getByLabel("Search records").fill("Order 09999");
  }, async () => { await expect(page.locator(".db-filter-note")).toContainText(/Showing \d+ of 100,000/); });
  await page.getByLabel("Search records").fill("");

  const board = await measure("switch to board grouped by status", async () => {
    await page.getByRole("tab", { name: /By stage/ }).click();
  }, async () => { await expect(page.locator(".db-board-col").first()).toBeVisible(); });

  await page.getByRole("tab", { name: /All/ }).click();
  const scroll = page.locator(".db-table-scroll");
  const scrollMs = await measure("scroll to the end", async () => {
    await scroll.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  }, async () => { await expect(page.locator(".db-row").nth(2)).toBeVisible(); });
  const rows = await page.locator(".db-row").count();

  const reload = await measure("reload until the table shows all records", () => page.reload().then(() => undefined), async () => {
    await expect(footer).toContainText("100,000 records", { timeout: 20_000 });
  });
  console.log(`[perf] generate 100k records: ${generateMs} ms; rendered rows in DOM: ${rows}`);
  expect(rows).toBeLessThan(80); // virtualised
  expect(open).toBeLessThan(3000);
  expect(sortFormula).toBeLessThan(3000);
  expect(search).toBeLessThan(2000);
  expect(board).toBeLessThan(2000);
  expect(scrollMs).toBeLessThan(1500);
  expect(reload).toBeLessThan(8000);
});
