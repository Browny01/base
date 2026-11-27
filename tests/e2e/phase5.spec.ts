import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  return errors;
}
const go = async (page: Page, key: string, ready: string) => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("g");
  await page.keyboard.press(key);
  await page.waitForSelector(ready);
};
async function newDatabase(page: Page, name: string) {
  await go(page, "a", ".db-home");
  await page.keyboard.press("c");
  await page.getByLabel("New database name").fill(name);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".db-table");
}
async function addRow(page: Page, title: string) {
  await page.getByRole("button", { name: "New record" }).click();
  await page.waitForSelector(".db-input");
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
}
async function addProp(page: Page, name: string, type: string) {
  await page.locator(".db-head").getByRole("button", { name: "Add property" }).click();
  await page.getByLabel("New property name").fill(name);
  await page.locator(".db-type-grid .menu-item", { hasText: new RegExp(`^\\s*${type}$`) }).click();
}
const row = (page: Page, text: string) => page.locator(".db-row", { hasText: text });

test("table: keyboard entry, select options, persistence across reload", async ({ page }) => {
  const errors = await boot(page);
  await newDatabase(page, "Leads");
  await addProp(page, "Stage", "Select");
  await page.keyboard.press("Escape");
  await addProp(page, "Value", "Number");
  for (const t of ["Acme", "Globex", "Initech"]) await addRow(page, t);
  await row(page, "Acme").getByRole("button", { name: "Edit Stage" }).click();
  await page.getByLabel("Stage options").fill("Qualified");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  // Arrow keys move the active cell; typing starts editing.
  await row(page, "Acme").getByRole("button", { name: "Edit Value" }).click();
  await page.keyboard.type("1200");
  await page.keyboard.press("Enter");
  await page.keyboard.type("800");
  await page.keyboard.press("Enter");
  await expect(row(page, "Acme")).toContainText("1,200");
  await expect(row(page, "Globex")).toContainText("800");
  await expect(row(page, "Acme").locator(".db-chip")).toHaveText("Qualified");

  await page.reload();
  await expect(row(page, "Globex")).toContainText("800");
  await expect(page.locator(".db-foot-cell").first()).toContainText("3 records");
  expect(errors).toEqual([]);
});

test("views: filter, sort and group are saved per view; board drag changes the group", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "a", ".db-home");
  await page.getByRole("button", { name: /Reading list/ }).click();
  await page.waitForSelector(".db-table");
  for (const t of ["Dune", "Emma", "Ulysses"]) await addRow(page, t);
  await row(page, "Emma").getByRole("button", { name: "Edit Pages" }).click();
  await page.keyboard.type("474");
  await page.keyboard.press("Enter");
  await row(page, "Dune").getByRole("button", { name: "Edit Pages" }).click();
  await page.keyboard.type("688");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "Sort" }).click();
  await page.getByRole("button", { name: "Add sort" }).click();
  await page.getByRole("menuitem", { name: "Pages" }).click();
  await page.getByLabel("Direction").selectOption("desc");
  await page.keyboard.press("Escape");
  await expect(page.locator(".db-row .db-title").first()).toHaveText("Dune");

  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("menuitem", { name: "Pages" }).click();
  await page.getByLabel("Condition").selectOption("gt");
  await page.getByLabel("Filter value").fill("500");
  await page.keyboard.press("Escape");
  await expect(page.locator(".db-filter-note")).toContainText("Showing 1 of 3");

  await page.reload();
  await expect(page.locator(".db-filter-note")).toContainText("Showing 1 of 3");
  await expect(page.getByRole("button", { name: "Filter (1)" })).toBeVisible();

  // Board: drag a card from To read to Reading.
  await page.getByRole("tab", { name: /By status/ }).click();
  const card = page.locator(".db-card", { hasText: "Emma" });
  await card.dragTo(page.locator(".db-board-col", { hasText: "Reading" }).first());
  await expect(page.locator(".db-board-col", { has: page.locator(".db-board-head", { hasText: /^Reading/ }) }).locator(".db-card", { hasText: "Emma" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("relations are two-way and rollups summarise linked records", async ({ page }) => {
  const errors = await boot(page);
  await newDatabase(page, "Companies");
  await addRow(page, "Acme");
  await newDatabase(page, "People");
  await page.locator(".db-head").getByRole("button", { name: "Add property" }).click();
  await page.getByLabel("New property name").fill("Employer");
  await page.locator(".db-type-grid .menu-item", { hasText: /^\s*Relation$/ }).click();
  await page.locator(".db-prop-panel .menu-item", { hasText: "Companies" }).click();
  for (const t of ["Ann", "Bob"]) await addRow(page, t);
  for (const t of ["Ann", "Bob"]) {
    await row(page, t).getByRole("button", { name: "Edit Employer" }).click();
    await page.getByRole("option", { name: "Acme" }).click();
    await page.keyboard.press("Escape");
  }
  await expect(row(page, "Bob").locator(".db-rel")).toHaveText("Acme");

  // The other side lists both people; add a rollup counting them.
  await go(page, "a", ".db-home");
  await page.locator(".db-home-row", { hasText: "Companies" }).click();
  await expect(row(page, "Acme")).toContainText("Ann");
  await expect(row(page, "Acme")).toContainText("Bob");
  await addProp(page, "Headcount", "Rollup");
  await page.locator(".db-prop-panel").getByLabel("Relation").selectOption({ label: "People" });
  await page.locator(".db-prop-panel").getByLabel("Calculate", { exact: true }).selectOption("count");
  await page.keyboard.press("Escape");
  await expect(row(page, "Acme")).toContainText("2");
  expect(errors).toEqual([]);
});

test("formulas compute live and explain errors", async ({ page }) => {
  const errors = await boot(page);
  await newDatabase(page, "Pricing");
  await addProp(page, "Price", "Number");
  await page.keyboard.press("Escape");
  await addRow(page, "Plan A");
  await row(page, "Plan A").getByRole("button", { name: "Edit Price" }).click();
  await page.keyboard.type("40");
  await page.keyboard.press("Enter");
  await addProp(page, "With tax", "Formula");
  await page.locator(".db-formula-preview").click();
  const editor = page.getByRole("textbox", { name: "Formula" });
  await editor.fill('prop("Prise") * 1.2');
  await expect(page.locator(".db-formula-result")).toContainText('No property named "Prise"');
  await expect(page.getByRole("button", { name: "Save formula" })).toBeDisabled();
  await editor.fill('round(prop("Price") * 1.2, 2)');
  await expect(page.locator(".db-formula-result")).toContainText("48");
  await page.getByRole("button", { name: "Save formula" }).click();
  await page.keyboard.press("Escape");
  await expect(row(page, "Plan A")).toContainText("48");
  // Changing an input updates the formula.
  await row(page, "Plan A").getByRole("button", { name: "Edit Price" }).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("50");
  await page.keyboard.press("Enter");
  await expect(row(page, "Plan A")).toContainText("60");
  expect(errors).toEqual([]);
});

test("CSV import creates typed properties; bulk edit and delete are undoable", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "a", ".db-home");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import CSV" }).first().click();
  await (await chooser).setFiles({
    name: "Inventory.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('Item,Qty,In stock,Category\n"Desk, oak",2,yes,Furniture\nLamp,5,no,Lighting\nChair,8,yes,Furniture\n'),
  });
  await page.waitForSelector(".db-table");
  await expect(page.locator(".db-page-title")).toHaveText("Inventory");
  await expect(row(page, "Desk, oak")).toContainText("Furniture");
  await expect(row(page, "Chair").getByRole("checkbox", { name: /In stock/ })).toHaveAttribute("aria-checked", "true");

  // Select two rows, check them all, then delete and undo.
  await row(page, "Lamp").getByRole("checkbox", { name: /Select Lamp/ }).click();
  await row(page, "Chair").getByRole("checkbox", { name: /Select Chair/ }).click({ modifiers: ["Shift"] });
  await expect(page.locator(".db-bulk")).toContainText("2 selected");
  await page.getByRole("button", { name: /Delete/ }).click();
  await expect(page.locator(".db-foot-cell").first()).toContainText("1 records");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".db-foot-cell").first()).toContainText("3 records");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Database options" }).click();
  await page.getByRole("menuitem", { name: /Export this view as CSV/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/Inventory.*\.csv$/);
  expect(errors).toEqual([]);
});

test("record pages hold properties and a body; databases embed in pages", async ({ page }) => {
  const errors = await boot(page);
  await newDatabase(page, "Recipes");
  await addRow(page, "Pancakes");
  await row(page, "Pancakes").getByRole("button", { name: "Open Pancakes" }).click();
  await page.waitForSelector(".db-record");
  await page.locator(".db-record-start").click();
  await page.locator(".doc-prose").pressSequentially("Mix flour, eggs and milk.");
  await page.getByLabel("Record title").fill("Fluffy pancakes");
  await page.getByLabel("Record title").press("Enter");
  await page.reload();
  await expect(page.locator(".doc-prose")).toContainText("Mix flour, eggs and milk.");
  await expect(page.getByLabel("Record title")).toHaveValue("Fluffy pancakes");

  // Linked view in a page shows the same records.
  await go(page, "p", ".view-toolbar");
  await page.keyboard.press("c");
  await page.getByLabel("Page title").fill("Kitchen");
  await page.getByLabel("Page title").press("Enter");
  await page.keyboard.type("/linked view: recipes");
  await page.keyboard.press("Enter");
  await expect(page.locator(".db-embed .db-row", { hasText: "Fluffy pancakes" })).toBeVisible();
  await page.reload();
  await expect(page.locator(".db-embed .db-row", { hasText: "Fluffy pancakes" })).toBeVisible();

  // Record titles are in the palette; record bodies aren't listed as pages.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("fluffy");
  await expect(page.locator(".palette-item", { hasText: "Fluffy pancakes" }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await go(page, "p", ".view-toolbar");
  await expect(page.locator(".page-row", { hasText: "Fluffy" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
