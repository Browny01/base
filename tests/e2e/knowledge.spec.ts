import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  return errors;
}

async function newPage(page: Page, title: string, body?: string) {
  await page.keyboard.press("Control+Alt+n");
  await page.getByLabel("Page title").fill(title);
  await page.keyboard.press("Enter");
  if (body) await page.keyboard.type(body);
}

test("slash commands and markdown shortcuts build blocks that persist", async ({ page }) => {
  const errors = await boot(page);
  await newPage(page, "Blocks");
  const k = page.keyboard;
  await k.type("/h1");
  await k.press("Enter");
  await k.type("Heading");
  await k.press("Enter");
  await k.type("- bullet one");
  await k.press("Enter");
  await k.press("Enter");
  await k.type("/check");
  await k.press("Enter");
  await k.type("todo item");
  const editor = page.getByLabel("Page content");
  await expect(editor.locator("h1")).toHaveText("Heading");
  await expect(editor.locator("ul:not([data-type]) li")).toHaveText("bullet one");
  await expect(editor.locator('ul[data-type="taskList"] li > div')).toHaveText("todo item");
  await page.waitForTimeout(700);
  await page.reload();
  await page.locator(".nav-item", { hasText: "Blocks" }).first().click();
  await expect(page.getByLabel("Page content").locator("h1")).toHaveText("Heading");
  await expect(page.getByLabel("Page content").locator('ul[data-type="taskList"] li > div')).toHaveText("todo item");
  expect(errors).toEqual([]);
});

test("[[ links create backlinks shown in the inspector", async ({ page }) => {
  await boot(page);
  await newPage(page, "Target note", "Target body.");
  await newPage(page, "Source note", "See ");
  await page.keyboard.type("[[Target");
  await expect(page.getByRole("option", { name: "Target note" })).toBeVisible();
  await page.keyboard.press("Enter");
  const link = page.getByLabel("Page content").locator(".wikilink");
  await expect(link).toHaveText("Target note");
  await page.waitForTimeout(600);
  await link.click();
  await expect(page.getByLabel("Page title")).toHaveValue("Target note");
  await page.keyboard.press("Control+Period");
  await expect(page.locator(".inspector .link-row", { hasText: "Source note" })).toBeVisible();
});

test("pages go to trash with subpages, restore, and delete permanently", async ({ page }) => {
  await boot(page);
  await newPage(page, "Doomed parent");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Add subpage" }).click();
  await page.getByLabel("Page title").fill("Doomed child");
  await page.locator(".nav-item", { hasText: "Doomed parent" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to trash" }).click();
  await expect(page.getByText(/and 1 subpage to trash/)).toBeVisible();
  await expect(page.locator(".nav-item", { hasText: "Doomed" })).toHaveCount(0);

  await page.getByLabel("Trash", { exact: true }).click();
  const row = page.locator(".trash-row", { hasText: "Doomed parent" });
  await expect(row).toBeVisible();
  await expect(page.locator(".trash-row", { hasText: "Doomed child" })).toHaveCount(0); // folded under parent
  await row.getByRole("button", { name: "Restore" }).click();
  await page.locator(".nav-item", { hasText: "Doomed parent" }).first().click();
  await page.locator(".nav-item", { hasText: "Doomed parent" }).first().locator(".nav-twisty").click();
  await expect(page.locator(".nav-item", { hasText: "Doomed child" })).toBeVisible();

  // Now delete forever.
  await page.locator(".nav-item", { hasText: "Doomed parent" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to trash" }).click();
  await page.getByLabel("Trash", { exact: true }).click();
  await page.locator(".trash-row", { hasText: "Doomed parent" }).getByRole("button", { name: "Delete permanently" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("Trash is empty")).toBeVisible();
});

test("full-text search finds page content in the palette", async ({ page }) => {
  await boot(page);
  await newPage(page, "Meeting notes", "We agreed to migrate billing to quarterly invoices.");
  await page.waitForTimeout(700);
  await page.keyboard.press("Escape");
  await page.locator(".nav-item", { hasText: "Home" }).first().click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("quarterly invo");
  const hit = page.getByRole("option", { name: /Meeting notes/ });
  await expect(hit).toBeVisible();
  await expect(hit).toContainText("quarterly invoices");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Page title")).toHaveValue("Meeting notes");
});

test("tags: add to a page, list by tag", async ({ page }) => {
  await boot(page);
  await newPage(page, "Tagged page", "body");
  await page.getByRole("button", { name: "Add tag" }).click();
  await page.getByLabel("Tag name").fill("research");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator(".tag-chip", { hasText: "research" })).toBeVisible();
  await page.locator(".nav-item", { hasText: "research" }).click();
  await expect(page.locator(".trash-row", { hasText: "Tagged page" })).toBeVisible();
});

test("backup now, then restore as a new workspace", async ({ page }) => {
  await boot(page);
  await newPage(page, "Precious data", "Do not lose this.");
  await page.waitForTimeout(700);
  await page.keyboard.press("Escape");
  await page.locator("body").click({ position: { x: 5, y: 450 } });
  await page.keyboard.press("Control+Comma");
  await page.getByRole("button", { name: "Data & storage" }).click();
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByText("Backup created")).toBeVisible();
  const row = page.getByTestId("backup-row").first();
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".ws-switch")).toContainText("restored");
  await expect(page.locator(".nav-item", { hasText: "Precious data" })).toBeVisible();
});
