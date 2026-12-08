import { expect, test, type Page } from "@playwright/test";
import { agentCalls, mockDesktop } from "./agents-mock";

async function boot(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  return errors;
}

async function openBoard(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("g");
  await page.keyboard.press("m");
  await expect(page.locator(".agents-headline")).toBeVisible();
}

test("browser build explains the board is desktop-only", async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("g");
  await page.keyboard.press("m");
  await expect(page.getByText(/desktop app/i).first()).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog").getByText("Agents", { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("board: summary, needs you, escaped text, delayed undoable answers", async ({ page }) => {
  await mockDesktop(page);
  const errors = await boot(page);
  await openBoard(page);

  await expect(page.locator(".agents-headline")).toHaveText("3 waiting on you");
  await expect(page.locator(".agents-chips")).toContainText("1 failed");
  await expect(page.getByText("The Agent API is off")).toBeVisible();

  // Longest-waiting first: the migration question, then the T3 approval.
  const cards = page.locator(".agents-card");
  await expect(cards.first()).toContainText("Search index migration");
  await expect(cards.first().locator(".agents-rec")).toHaveText("Recommended");
  await expect(cards.first().locator(".agents-warn")).toContainText("Also on branch feature/search");
  await expect(cards.nth(1)).toContainText("Approve running npm install?");

  // Agent text is shown literally, never as HTML.
  await expect(page.getByText("<b>Which</b> headline should ship?")).toBeVisible();
  await expect(page.locator(".agents-card b")).toHaveCount(0);

  // One-tap answer waits, can be undone with z, then sends.
  await cards.first().click({ position: { x: 8, y: 8 } });
  await page.keyboard.press("1");
  await expect(cards.first().locator(".agents-pending")).toContainText("Rebuild now");
  await page.keyboard.press("z");
  await expect(page.locator(".agents-pending")).toHaveCount(0);
  await cards.first().getByRole("button", { name: /After the release/ }).click();
  await expect(page.locator(".agents-pending")).toBeVisible();
  await expect.poll(async () => (await agentCalls(page)).filter((c) => c.cmd === "agents_reply"), { timeout: 10_000 })
    .toEqual([{ cmd: "agents_reply", args: { postId: "p-migrate", message: "After the release", resolve: true } }]);
  await expect(page.getByText("Search index migration")).toHaveCount(0);
  await expect(page.locator(".agents-headline")).toHaveText("2 waiting on you");

  // Notes and tasks go to Rust.
  await page.getByPlaceholder(/Leave a note/).fill("Deploy window is 3pm");
  await page.getByPlaceholder(/Leave a note/).press("Enter");
  await expect(page.getByText("Deploy window is 3pm")).toBeVisible();

  // Repo filter.
  await page.getByRole("button", { name: "Filter by repo" }).click();
  await page.getByRole("menuitem", { name: "site" }).click();
  await expect(page.locator(".agents-headline")).toHaveText("1 waiting on you");
  expect(errors).toEqual([]);
});

test("settings: Agent API is off by default and the token is hidden", async ({ page }) => {
  await mockDesktop(page);
  await boot(page);
  await page.locator(".sidebar").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Agents" }).click();
  await expect(page.getByRole("switch", { name: /Agent API/ })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("test-token-not-a-secret")).toHaveCount(0);
});
