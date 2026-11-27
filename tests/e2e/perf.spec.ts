import { expect, test } from "@playwright/test";

/**
 * Large-workspace timing. Not a pass/fail benchmark — it records numbers in the
 * test output for docs/PERFORMANCE.md and fails only on gross regressions.
 */
test("50k tasks / 10k pages stay responsive", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();

  // Generate through the real UI.
  await page.keyboard.press("Control+Comma");
  await page.getByRole("button", { name: "Data & storage" }).click();
  const t0 = Date.now();
  await page.locator(".settings-row", { hasText: "Generate a large workspace" }).getByRole("button", { name: "Generate" }).click();
  await expect(page.getByText("Generate test data finished")).toBeVisible({ timeout: 120_000 });
  const generateMs = Date.now() - t0;

  const measure = async (label: string, action: () => Promise<void>, ready: () => Promise<void>) => {
    const start = Date.now();
    await action();
    await ready();
    const ms = Date.now() - start;
    console.log(`[perf] ${label}: ${ms} ms`);
    return ms;
  };

  const anytime = await measure(
    "navigate to Anytime (40k open tasks)",
    async () => {
      await page.keyboard.press("g");
      await page.keyboard.press("t");
      await page.getByRole("tab", { name: "Anytime" }).click();
    },
    async () => { await expect(page.locator(".task-row").first()).toBeVisible(); },
  );
  const palette = await measure(
    "open palette",
    () => page.keyboard.press("Control+k"),
    async () => { await expect(page.getByRole("combobox")).toBeVisible(); },
  );
  const search = await measure(
    "palette search across 60k titles",
    () => page.keyboard.type("refactor"),
    async () => { await expect(page.getByRole("option", { name: /refactor/ }).first()).toBeVisible(); },
  );
  await page.keyboard.press("Escape");
  const reload = await measure(
    "reload + load workspace (IndexedDB)",
    () => page.reload().then(() => undefined),
    // Ready = the full 40k-task list is on screen (not just a first row from a stale cache).
    async () => { await expect(page.locator(".view-count")).toHaveText(/\d{2},\d{3} tasks/, { timeout: 10_000 }); },
  );
  const rows = await page.locator(".task-row").count();
  console.log(`[perf] generate 60k records: ${generateMs} ms; rendered rows in DOM: ${rows}`);

  expect(rows).toBeLessThan(120); // virtualised
  expect(anytime).toBeLessThan(1500);
  expect(palette).toBeLessThan(500);
  expect(search).toBeLessThan(1500);
  expect(reload).toBeLessThan(5000);
});
