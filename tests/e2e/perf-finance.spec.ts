import { expect, test } from "@playwright/test";

/** 50k transactions: overview, transaction list, search, insights, reload. Records timings for docs/PERFORMANCE.md. */
test("50k transactions stay responsive", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Control+Comma");
  await page.getByRole("button", { name: "Data & storage" }).click();
  await page.locator(".settings-row", { hasText: "Generate large finances" }).getByRole("button", { name: "Generate" }).click();
  await expect(page.getByText("Generate test finance finished")).toBeVisible({ timeout: 180_000 });

  const measure = async (label: string, action: () => Promise<void>, ready: () => Promise<void>) => {
    const start = Date.now();
    await action();
    await ready();
    const ms = Date.now() - start;
    console.log(`[perf] ${label}: ${ms} ms`);
    return ms;
  };
  const go = async (key: string) => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("g");
    await page.keyboard.press(key);
  };
  const overview = await measure("finance overview (cash flow, net worth, categories)", () => go("f"), async () => {
    await expect(page.locator(".mod-stat", { hasText: "Net worth" })).toBeVisible();
  });
  const list = await measure("transaction list", () => page.locator(".view-toolbar").getByRole("tab", { name: "Transactions", exact: true }).click(), async () => {
    await expect(page.locator(".mod-filters-bar .view-count")).toContainText("50,000");
  });
  const rows = await page.locator(".mod-table[data-kind=txns] .mod-row").count();
  const search = await measure("search payees", () => page.getByLabel("Search transactions").fill("Market 7"), async () => {
    await expect(page.locator(".mod-filters-bar .view-count")).not.toContainText("50,000");
  });
  const insights = await measure("insights, year view", async () => {
    await go("n");
    await page.locator(".view-toolbar").getByRole("button", { name: "Year", exact: true }).click();
  }, async () => { await expect(page.locator(".mod-card", { hasText: "Money in and out" })).toBeVisible(); });
  const reload = await measure("reload until the finance overview shows", async () => {
    await page.reload();
    await expect(page.locator(".sidebar")).toBeVisible();
    await go("f");
  }, async () => { await expect(page.locator(".mod-stat", { hasText: "Net worth" })).toBeVisible({ timeout: 20_000 }); });
  console.log(`[perf] rendered transaction rows in DOM: ${rows}`);
  expect(rows).toBeLessThan(80); // virtualised
  expect(overview).toBeLessThan(3000);
  expect(list).toBeLessThan(3000);
  expect(search).toBeLessThan(2000);
  expect(insights).toBeLessThan(3000);
  expect(reload).toBeLessThan(6000);
});
