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

test("goal hierarchy: sub-goals, key results, check-ins and linked projects", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "l", ".pane .empty");
  await page.keyboard.press("c");
  await page.getByLabel("New goal name").fill("Grow the studio");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const row = page.locator(".goal-row", { hasText: "Grow the studio" });
  await row.getByRole("button", { name: /Add sub-goal/ }).click();
  await page.getByLabel("New goal name").fill("Sign retainers");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator(".goal-row", { hasText: "Sign retainers" })).toHaveAttribute("aria-level", "2");

  await page.locator(".goal-row", { hasText: "Sign retainers" }).click();
  await page.getByLabel("New key result").fill("Retainers");
  await page.keyboard.press("Enter");
  await page.getByLabel("Retainers target").fill("4");
  await page.getByLabel("Retainers target").blur();
  await page.getByLabel("Retainers current").fill("2");
  await page.getByLabel("Retainers current").blur();
  await expect(page.locator(".project-head .project-progress")).toContainText("50%");
  await page.getByLabel("Check-in note").fill("Two signed, two in talks");
  await page.getByRole("button", { name: "Save check-in" }).click();
  await expect(page.locator(".checkins")).toContainText("Two signed, two in talks");

  // Parent rolls up the child; a linked project's tasks count too.
  await go(page, "l", ".goal-tree");
  await expect(page.locator(".goal-row", { hasText: "Grow the studio" })).toContainText("50%");
  await page.locator(".goal-row", { hasText: "Grow the studio" }).click();
  await page.getByRole("button", { name: /Link project/ }).click();
  await page.getByRole("menuitem", { name: "New project for this goal" }).click();
  await expect(page.locator(".project-title")).toHaveValue("Grow the studio");
  await go(page, "l", ".goal-tree");
  await page.getByRole("button", { name: "Life roadmap" }).click();
  await expect(page.locator(".life-roadmap .timeline-row")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("habits: tap to log, streaks survive reload, routines log linked habits", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "b", ".pane .empty");
  await page.keyboard.press("c");
  await page.getByLabel("New habit name").fill("Stretch");
  await page.keyboard.press("Enter");
  await page.getByLabel("New habit name").fill("Drink 8 glasses");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const stretch = page.locator(".habit-grid-row", { hasText: "Stretch" });
  // Yesterday and the day before, then today via the big check.
  await stretch.locator(".habit-cell").nth(4).click();
  await stretch.locator(".habit-cell").nth(5).click();
  await stretch.getByRole("button", { name: "Stretch: not done" }).click();
  await expect(stretch.locator(".habit-stat").first()).toHaveText("3 days");
  const water = page.locator(".habit-grid-row", { hasText: "Drink 8" });
  await water.getByRole("button", { name: /Drink 8 glasses: 0 of 8/ }).click();
  await water.getByRole("button", { name: /Drink 8 glasses: 1 of 8/ }).click();
  await expect(water.getByRole("button", { name: /Drink 8 glasses: 2 of 8/ })).toBeVisible();

  await page.reload();
  await expect(page.locator(".habit-grid-row", { hasText: "Stretch" }).locator(".habit-stat").first()).toHaveText("3 days");

  // Clearing today keeps the streak from yesterday.
  await page.locator(".habit-grid-row", { hasText: "Stretch" }).getByRole("button", { name: "Stretch: done" }).click();
  await expect(page.locator(".habit-grid-row", { hasText: "Stretch" }).locator(".habit-stat").first()).toHaveText("2 days");

  // A routine step linked to the habit logs it when the routine is finished.
  await page.getByRole("tab", { name: "Routines" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Step 1", { exact: true }).fill("Stretch for five");
  await page.getByLabel("Step 1", { exact: true }).blur();
  await page.getByRole("button", { name: "Log habit" }).click();
  await page.getByRole("menuitem", { name: "Stretch" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("checkbox", { name: "Stretch for five" }).click();
  await page.getByRole("button", { name: "Finish routine" }).click();
  await page.getByRole("tab", { name: "Today" }).click();
  await expect(page.locator(".habit-grid-row", { hasText: "Stretch" }).getByRole("button", { name: "Stretch: done" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("habit detail: history heatmap and settings", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "b", ".pane .empty");
  await page.keyboard.press("c");
  await page.getByLabel("New habit name").fill("Gym");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.locator(".habit-name", { hasText: "Gym" }).click();
  await expect(page.locator(".heatmap .heatmap-col")).toHaveCount(53);
  await page.getByRole("button", { name: "On days" }).click();
  await expect(page.getByRole("group", { name: "Days" })).toBeVisible();
  await page.getByRole("group", { name: "Days" }).getByRole("button", { name: "Mon" }).click();
  await expect(page.locator(".habit-log-day").first()).toBeVisible();
  await page.locator(".habit-log-day").nth(1).click();
  await expect(page.locator(".habit-stat-box").nth(4)).toContainText("1");
  expect(errors).toEqual([]);
});

test("journal: entries, privacy and mood", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "j", ".journal-top");
  await page.locator(".journal-today").getByRole("radio", { name: "Mood: Great" }).click();
  await page.getByRole("button", { name: /New entry/ }).click();
  await page.getByRole("menuitem", { name: /Decision/ }).click();
  await expect(page.locator(".journal-bar")).toContainText("Decision");
  await page.getByLabel("Page title").fill("Hire a contractor zebrafish");
  await page.getByRole("button", { name: "Not private" }).click();
  await expect(page.getByRole("button", { name: "Private" })).toBeVisible();

  // Private entries don't show in the palette or the pages list.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("zebrafish");
  await expect(page.locator(".palette")).not.toContainText("Hire a contractor");
  await page.keyboard.press("Escape");
  await go(page, "p", ".view-toolbar");
  await expect(page.locator(".page-row", { hasText: "zebrafish" })).toHaveCount(0);

  await go(page, "j", ".journal-row");
  const entry = page.locator(".journal-row", { hasText: "zebrafish" });
  await expect(entry.locator(".journal-preview")).toHaveAttribute("data-blur", "true");
  await expect(page.locator(".journal-row", { hasText: "Daily note" })).toBeVisible();
  await page.getByRole("tab", { name: "Reviews" }).click();
  await expect(page.locator(".journal-row")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("weekly review surfaces completed work and inserts a summary", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "t", ".view-toolbar");
  await page.keyboard.press("c");
  await page.getByLabel("New task title").fill("Ship the invoice batch");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.locator(".task-row", { hasText: "Ship the invoice batch" }).getByRole("checkbox").click();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("Weekly review");
  await page.locator(".palette-item", { hasText: /^Weekly review/ }).first().click();
  const panel = page.locator(".review-panel");
  await expect(panel).toContainText("Ship the invoice batch");
  await panel.getByRole("button", { name: "Insert summary" }).click();
  await expect(page.locator(".doc-editor")).toContainText("1 tasks completed");

  // Asking again opens the same review.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Weekly review");
  await page.locator(".palette-item", { hasText: /^Weekly review/ }).first().click();
  await go(page, "j", ".journal-row");
  await page.getByRole("tab", { name: "Reviews" }).click();
  await expect(page.locator(".journal-row")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("Home personal preset shows habits, goals and journal", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "b", ".pane .empty");
  await page.keyboard.press("c");
  await page.getByLabel("New habit name").fill("Walk");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await go(page, "h", ".home");
  await page.locator(".pane-header").getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("menuitem", { name: "Personal" }).click();
  const habits = page.locator(".widget", { has: page.getByRole("heading", { name: "Habits" }) });
  await habits.getByRole("button", { name: "Walk: not done" }).click();
  await expect(habits.getByRole("button", { name: "Walk: done" })).toBeVisible();
  await expect(page.locator(".widget", { has: page.getByRole("heading", { name: "Journal" }) }).locator(".home-prompt")).not.toBeEmpty();
  expect(errors).toEqual([]);
});
