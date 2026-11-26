import { expect, test, type Page } from "@playwright/test";

/** Fresh storage per test: each test gets its own browser context already. */
async function boot(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  return errors;
}

test("boots to Home with seeded workspace and no errors", async ({ page }) => {
  const errors = await boot(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good (morning|afternoon|evening)/);
  await expect(page.locator(".ws-switch")).toContainText("Personal");
  expect(errors).toEqual([]);
});

test("create, complete, undo and persist a task with the keyboard", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await expect(page.locator(".view-tab[aria-selected=true]")).toHaveText("Today");
  await page.keyboard.press("c");
  await page.getByLabel("New task title").fill("Draft investor update");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const row = page.locator(".task-row", { hasText: "Draft investor update" });
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("x");
  await expect(row).toHaveAttribute("data-done", "true");
  await page.keyboard.press("Control+z");
  await expect(row).toHaveAttribute("data-done", "false");

  await page.keyboard.press("1");
  await expect(row.locator(".priority-urgent")).toBeVisible();

  await page.reload();
  await expect(page.locator(".task-row", { hasText: "Draft investor update" })).toBeVisible();
});

test("command palette searches pages and navigates", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("welcome");
  await expect(page.getByRole("option").first()).toContainText("Welcome to Base");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Page title")).toHaveValue("Welcome to Base");
});

test("quick capture lands in Inbox and converts to a task", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("q");
  await page.getByLabel("Capture text").fill("Renew domain for Systemly");
  await page.keyboard.press("Enter");
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  const row = page.locator(".inbox-row", { hasText: "Renew domain" });
  await expect(row).toBeVisible();
  await row.click();
  await page.keyboard.press("t");
  await expect(row).toHaveCount(0);
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await page.getByRole("tab", { name: "Anytime" }).click();
  await expect(page.locator(".task-row", { hasText: "Renew domain for Systemly" })).toBeVisible();
});

test("page edits autosave and survive reload", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Control+Alt+n");
  await page.getByLabel("Page title").fill("Q1 plan");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hire a designer.");
  await expect(page.locator(".tab[aria-selected=true]")).toContainText("Q1 plan");
  await page.waitForTimeout(600);
  await page.reload();
  await page.locator(".nav-item", { hasText: "Q1 plan" }).first().click();
  await expect(page.getByLabel("Page content")).toHaveValue("Hire a designer.");
});

test("layout: sidebar, inspector, split view and tabs", async ({ page }) => {
  await boot(page);
  const app = page.locator(".app");
  await page.keyboard.press("Control+Backslash");
  await expect(app).toHaveAttribute("data-sidebar", "collapsed");
  await page.keyboard.press("Control+Backslash");
  await expect(app).toHaveAttribute("data-sidebar", "open");

  await page.keyboard.press("Control+Period");
  await expect(page.locator(".inspector-slot")).toHaveAttribute("data-open", "true");

  await page.keyboard.press("Control+Shift+Backslash");
  await expect(page.locator(".pane")).toHaveCount(2);
  await page.keyboard.press("Control+Shift+Backslash");
  await expect(page.locator(".pane")).toHaveCount(1);

  // Closing the split keeps its tab, like a browser.
  const tabs = await page.locator(".tab").count();
  await page.locator(".nav-item", { hasText: "Inbox" }).click({ modifiers: ["Control"] });
  await expect(page.locator(".tab")).toHaveCount(tabs + 1);
  await expect(page.locator(".tab[aria-selected=true]")).toContainText("Inbox");
});

test("workspaces are isolated", async ({ page }) => {
  await boot(page);
  await page.locator(".ws-switch").click();
  await page.getByRole("menuitem", { name: "New workspace…" }).click();
  await page.getByLabel("Workspace name").fill("Systemly");
  await page.keyboard.press("Enter");
  await expect(page.locator(".ws-switch")).toContainText("Systemly");
  await expect(page.locator(".nav-item", { hasText: "Welcome to Base" })).toHaveCount(0);
});

test("shortcut reference opens with ?", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Shift+Slash");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
});
