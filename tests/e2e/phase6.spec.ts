import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();
  return errors;
}
const go = async (page: Page, key: string) => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("g");
  await page.keyboard.press(key);
  await page.waitForSelector(".view-toolbar");
};
const tab = (page: Page, name: string) => page.locator(".view-toolbar").getByRole("tab", { name, exact: true });

test("people: contacts, timeline, follow-ups and pipeline to project", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "e");
  await tab(page, "Organisations").click();
  await page.keyboard.press("c");
  await page.getByLabel("New organisation name").fill("Acme Corp");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.press("Escape");
  await tab(page, "People").click();
  await page.keyboard.press("c");
  await page.getByLabel("New person name").fill("Ada Lovelace");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".mod-person-head");
  await page.locator(".mod-detail", { hasText: "Organisation" }).getByRole("button").click();
  await page.getByRole("menuitem", { name: "Acme Corp" }).click();
  await page.getByLabel("What happened").fill("Kickoff meeting");
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.locator(".mod-interaction input")).toHaveValue("Kickoff meeting");
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.locator(".project-head .chip")).toContainText("Follow up");

  // Meeting notes become a linked page.
  await page.getByRole("button", { name: "Write notes" }).click();
  await expect(page.locator(".doc-prose")).toContainText("Follow-ups");
  await page.keyboard.press("Alt+ArrowLeft");
  await page.waitForSelector(".mod-person-head");
  await expect(page.locator(".mod-links")).toContainText("Meeting with Ada Lovelace");

  await page.reload();
  await go(page, "e");
  await expect(page.locator(".mod-row", { hasText: "Ada Lovelace" })).toContainText("Acme Corp");
  await tab(page, "Follow-ups").click();
  await expect(page.locator(".mod-row", { hasText: "Ada Lovelace" })).toBeVisible();

  await tab(page, "Pipeline").click();
  await page.keyboard.press("c");
  await page.getByLabel("New opportunity name").fill("Website redesign");
  await page.keyboard.press("Enter");
  const card = page.locator(".mod-opp", { hasText: "Website redesign" });
  await card.dragTo(page.locator(".mod-stage", { hasText: "Proposal" }));
  await expect(page.locator(".mod-stage", { has: page.locator(".mod-stage-head", { hasText: /^Proposal/ }) }).locator(".mod-opp")).toHaveCount(1);
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Turn into project" }).click();
  await expect(page.locator(".project-title")).toHaveValue("Website redesign");
  expect(errors).toEqual([]);
});

test("learning: skill levels, roadmap to practice task, library progress", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "s");
  await tab(page, "Skills & interests").click();
  await page.keyboard.press("c");
  await page.getByLabel("New skill name").fill("Spanish");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const row = page.locator(".mod-row", { hasText: "Spanish" });
  await row.getByRole("radio", { name: "Novice" }).click();
  await row.locator(".mod-name").click();
  await page.getByLabel("New roadmap step").fill("Learn the past tense");
  await page.getByLabel("New roadmap step").press("Enter");
  await page.getByRole("button", { name: /Practice task/ }).click();
  await expect(page.locator(".mod-tasks")).toContainText("Practice: Learn the past tense");
  await expect(page.locator(".mod-history")).toContainText("Novice");

  // The practice task is a real task: it shows in Today.
  await go(page, "t");
  await expect(page.locator(".task-row", { hasText: "Practice: Learn the past tense" })).toBeVisible();

  await go(page, "s");
  await tab(page, "Library").click();
  await page.keyboard.press("c");
  await page.getByLabel("New library item title").fill("Dune — Frank Herbert");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.locator(".mod-row", { hasText: "Dune" }).locator(".mod-name").click();
  await page.getByRole("dialog").getByLabel("Status").selectOption("active");
  await page.getByLabel("Progress", { exact: true }).fill("100");
  await page.getByLabel("Total").fill("400");
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await go(page, "s");
  await expect(page.locator(".mod-card", { hasText: "Currently learning" })).toContainText("100/400");
  expect(errors).toEqual([]);
});

test("finance: exact amounts, transfers, budgets, CSV import without duplicates", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "f");
  await tab(page, "Accounts & settings").click();
  for (const name of ["Everyday", "Savings"]) {
    await page.getByLabel("New account name").fill(name);
    await page.getByRole("button", { name: "Add account" }).click();
  }
  await page.getByLabel("Opening balance of Everyday").fill("1,000.10");
  await page.getByLabel("Opening balance of Everyday").press("Enter");

  await tab(page, "Transactions").click();
  for (const [payee, amt] of [["Café", "0.10"], ["Bakery", "0.20"]] as const) {
    await page.getByLabel("Payee").fill(payee);
    await page.getByLabel("Amount", { exact: true }).fill(amt);
    await page.getByLabel("Category").fill("Dining");
    await page.getByLabel("Amount", { exact: true }).press("Enter");
  }
  await page.locator(".mod-addtxn").getByRole("button", { name: "Transfer", exact: true }).click();
  await page.getByLabel("Amount", { exact: true }).fill("100");
  await page.getByLabel("To account").selectOption({ label: "Savings" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.locator(".mod-filters-bar").getByRole("button", { name: "All accounts" }).click();
  await page.getByRole("menuitem", { name: "Everyday" }).click();
  // 1000.10 − 0.10 − 0.20 − 100 = 899.80, exactly.
  await expect(page.locator(".mod-filters-bar .view-count")).toContainText("899.80");

  await tab(page, "Budgets").click();
  await page.getByLabel("Budget category").fill("Dining");
  await page.getByLabel("Monthly limit").fill("10");
  await page.getByLabel("Monthly limit").press("Enter");
  await expect(page.locator(".mod-row", { hasText: "Dining" })).toContainText("$0.30");

  const csv = Buffer.from("Date,Description,Amount\n2026-11-02,Grocer,-45.50\n2026-11-03,Refund,12.00\n");
  for (let i = 0; i < 2; i++) {
    await page.locator('input[aria-label="Import CSV file"]').setInputFiles({ name: "bank.csv", mimeType: "text/csv", buffer: csv });
    await page.getByRole("dialog").getByLabel("Account").selectOption({ label: "Everyday (USD)" });
    await page.getByRole("button", { name: /^Import \d/ }).click();
  }
  await expect(page.locator(".toast").last()).toContainText("2 already imported were skipped");
  await tab(page, "Transactions").click();
  await expect(page.locator(".mod-row", { hasText: "Grocer" })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("resources: upload dedupes identical files; links, tags and previews", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "r");
  const file = { name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Findings\n\nUsers want offline sync.") };
  await page.locator('input[aria-label="Upload files"]').setInputFiles(file);
  await expect(page.locator(".mod-res-card")).toHaveCount(1);
  await page.locator('input[aria-label="Upload files"]').setInputFiles({ ...file, name: "copy.md" });
  await expect(page.locator(".toast").last()).toContainText("already stored");
  await expect(page.locator(".mod-res-card")).toHaveCount(1);
  await page.locator(".mod-res-card").click();
  await expect(page.locator(".mod-preview-text")).toContainText("Users want offline sync.");
  await page.getByLabel("Add a tag").fill("research");
  await page.getByLabel("Add a tag").press("Enter");
  await page.getByLabel("Collection").fill("Q3");
  await page.getByLabel("Collection").press("Enter");

  await go(page, "r");
  await page.keyboard.press("c");
  await page.getByLabel("New link URL").fill("example.com/article");
  await page.keyboard.press("Enter");
  await expect(page.locator(".mod-res-card", { hasText: "example.com/article" })).toBeVisible();
  await page.getByLabel("Search resources").fill("research");
  await expect(page.locator(".mod-res-card")).toHaveCount(1);

  // Resources are in the palette.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("notes");
  await expect(page.locator(".palette-item", { hasText: "notes" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("insights: tracked time against intended priorities", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "o");
  await page.keyboard.press("c");
  await page.getByLabel("New project name").fill("Launch");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".project-title");
  await go(page, "n");
  await expect(page.locator(".mod-card", { hasText: "Time vs intended priorities" })).toBeVisible();
  await page.getByRole("button", { name: "Set priorities" }).click();
  await page.getByLabel("Intended percent for Launch").fill("60");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Set priorities" }).click();
  await expect(page.getByLabel("Intended percent for Launch")).toHaveValue("60");
  await page.keyboard.press("Escape");
  await page.locator(".view-toolbar").getByRole("button", { name: "Month", exact: true }).click();
  await expect(page.locator(".view-toolbar strong")).toContainText(/\d{4}/);
  await page.getByRole("button", { name: "Cards" }).click();
  await page.getByRole("menuitem", { name: "Mood and energy" }).click();
  await expect(page.locator(".mod-card", { hasText: "Mood and energy" })).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".mod-card", { hasText: "Mood and energy" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
