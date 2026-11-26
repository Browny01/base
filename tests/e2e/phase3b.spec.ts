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
async function addTasks(page: Page, titles: string[]) {
  await go(page, "t", ".view-toolbar");
  await page.getByRole("tab", { name: "Anytime" }).click();
  await page.keyboard.press("c");
  for (const t of titles) {
    await page.getByLabel("New task title").fill(t);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("Escape");
}

test("multi-select and bulk edit tasks", async ({ page }) => {
  const errors = await boot(page);
  await addTasks(page, ["Bulk one", "Bulk two", "Bulk three"]);
  await page.locator(".task-row", { hasText: "Bulk one" }).click();
  await page.locator(".task-row", { hasText: "Bulk three" }).click({ modifiers: ["Shift"] });
  await expect(page.locator(".bulk-bar")).toContainText("3 selected");
  await page.locator(".bulk-bar").getByRole("button", { name: "Priority" }).click();
  await page.getByRole("menuitem", { name: /Urgent/ }).click();
  await expect(page.locator(".task-row", { hasText: "Bulk two" }).locator(".priority-urgent")).toBeVisible();
  await page.locator(".bulk-bar").getByRole("button", { name: /Complete/ }).click();
  await page.getByRole("tab", { name: "Logbook" }).click();
  await expect(page.locator(".task-row", { hasText: /Bulk/ })).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("Eisenhower matrix classifies tasks and accepts drops", async ({ page }) => {
  await boot(page);
  await addTasks(page, ["Matrix task"]);
  await page.getByRole("tab", { name: "Matrix" }).click();
  const drop = page.getByRole("region", { name: "Drop or defer" });
  await expect(drop.locator(".task-row", { hasText: "Matrix task" })).toBeVisible();
  await drop.locator(".task-row", { hasText: "Matrix task" }).dragTo(page.getByRole("region", { name: "Do now" }));
  await expect(page.getByRole("region", { name: "Do now" }).locator(".task-row", { hasText: "Matrix task" })).toBeVisible();
});

test("dependencies mark tasks as blocked", async ({ page }) => {
  await boot(page);
  await addTasks(page, ["Design API", "Build client"]);
  await page.locator(".task-row", { hasText: "Build client" }).click();
  await page.keyboard.press("Control+Period");
  await page.getByLabel("Add blocking task").fill("Design");
  await page.keyboard.press("Enter");
  await expect(page.locator(".task-row", { hasText: "Build client" }).getByText("Blocked")).toBeVisible();
  await page.locator(".task-row", { hasText: "Design API" }).locator(".check").click();
  await expect(page.locator(".task-row", { hasText: "Build client" }).getByText("Blocked")).toHaveCount(0);
});

test("planner: plan a suggested task, see workload, shut down the day", async ({ page }) => {
  await boot(page);
  await addTasks(page, ["Write proposal"]);
  await go(page, "w", ".planner-day");
  await page.locator(".planner-suggest", { hasText: "Write proposal" }).getByRole("button", { name: "Plan" }).click();
  await expect(page.locator(".planner-task", { hasText: "Write proposal" })).toBeVisible();
  await page.getByLabel("Estimate for Write proposal in minutes").fill("90");
  await expect(page.locator(".capacity-label").first()).toContainText(/planned/);
  await page.getByRole("button", { name: "Shut down day" }).click();
  await page.getByLabel("Reflection").fill("Good progress.");
  await page.getByRole("button", { name: "Finish day" }).click();
  await expect(page.getByText("Day shut down")).toBeVisible();
  await page.getByRole("tab", { name: "Upcoming" }).count(); // no-op: ensure page alive
  await go(page, "d", ".doc-prose");
  await expect(page.getByLabel("Page content")).toContainText("Shutdown");
  await expect(page.getByLabel("Page content")).toContainText("Good progress.");
});

test("planner week and year views render and accept drops", async ({ page }) => {
  await boot(page);
  await addTasks(page, ["Unscheduled thing"]);
  await go(page, "w", ".planner-day");
  await page.locator(".cal-toolbar").getByRole("button", { name: "Week" }).click();
  const card = page.locator(".week-backlog .week-card", { hasText: "Unscheduled thing" });
  await expect(card).toBeVisible();
  await card.dragTo(page.locator(".week-col").nth(3));
  await expect(page.locator(".week-col").nth(3).locator(".week-card", { hasText: "Unscheduled thing" })).toBeVisible();
  await page.locator(".cal-toolbar").getByRole("button", { name: "Year" }).click();
  await expect(page.locator(".year-month")).toHaveCount(12);
});

test("recurring event: edit only this occurrence", async ({ page }) => {
  await boot(page);
  await go(page, "c", ".cal-cols");
  await page.getByRole("button", { name: /Event/ }).first().click();
  await page.getByLabel("Event title").fill("Daily sync");
  await page.locator(".event-dialog").getByRole("button", { name: /Doesn't repeat/ }).click();
  await page.getByRole("menuitem", { name: "Daily" }).click();
  await page.getByRole("button", { name: "Create event" }).click();
  await page.keyboard.press("w");
  const syncs = page.locator(".cal-event-title .truncate", { hasText: /^Daily sync$/ });
  await expect(syncs.first()).toBeVisible();
  const before = await syncs.count();
  await syncs.last().click();
  await page.getByLabel("Event title").fill("Daily sync (moved)");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "This event" }).click();
  await expect(page.locator(".cal-event-title .truncate", { hasText: "Daily sync (moved)" })).toHaveCount(1);
  await expect(syncs).toHaveCount(before - 1);
});

test("calendar subscriptions and .ics export", async ({ page }) => {
  const ics = [
    "BEGIN:VCALENDAR", "X-WR-CALNAME:Team", "BEGIN:VEVENT", "UID:a@x",
    `DTSTART:${new Date(Date.now() + 3600_000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
    `DTEND:${new Date(Date.now() + 7200_000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
    "SUMMARY:Subscribed review", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  await page.route("https://cal.example.test/**", (r) => r.fulfill({ status: 200, body: ics, headers: { "content-type": "text/calendar", "access-control-allow-origin": "*" } }));
  await boot(page);
  await go(page, "c", ".cal-cols");
  await page.locator(".cal-panel-tabs").getByRole("button", { name: "Calendars" }).click();
  await page.getByLabel("Calendar address").fill("https://cal.example.test/team.ics");
  await page.getByLabel("Subscribe").click();
  await expect(page.getByText(/Calendar updated · 1 events/)).toBeVisible();
  await page.keyboard.press("d");
  await expect(page.locator(".cal-event[data-readonly]", { hasText: "Subscribed review" })).toBeVisible();
  await page.getByLabel(/Show cal.example.test|Show Team/).uncheck();
  await expect(page.locator(".cal-event", { hasText: "Subscribed review" })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .ics" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.ics$/);
});

test("areas and roadmap", async ({ page }) => {
  await boot(page);
  await go(page, "o", ".pane .empty, .projects-table");
  await page.keyboard.press("c");
  await page.getByLabel("New project name").fill("Roadmapped");
  await page.keyboard.press("Enter");
  await page.getByLabel("Target date").fill(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  await go(page, "o", ".projects-table");
  await page.getByRole("button", { name: "New area" }).click();
  await page.getByLabel("New area name").fill("Business");
  await page.keyboard.press("Enter");
  await page.locator(".projects-row", { hasText: "Roadmapped" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Area" }).click();
  await page.getByRole("menuitem", { name: "Business" }).click();
  await expect(page.getByLabel("Area name")).toHaveValue("Business");
  await page.getByRole("button", { name: "Roadmap", exact: true }).click();
  await expect(page.locator(".roadmap-bar")).toHaveCount(1);
  await page.getByRole("button", { name: "All workspaces" }).click();
  await expect(page.locator(".timeline-row", { hasText: "Roadmapped" })).toBeVisible();
});

test("Home widgets reorder by drag and focus widget starts a session", async ({ page }) => {
  await boot(page);
  await go(page, "h", ".widgets");
  await page.getByRole("button", { name: "Customize" }).click();
  await page.locator(".widget-add").click();
  await page.getByRole("menuitem", { name: "Focus" }).click();
  const first = page.locator(".widget").first();
  const firstName = await first.getAttribute("aria-label");
  await page.getByRole("region", { name: "Focus" }).dragTo(first);
  await expect(page.locator(".widget").first()).toHaveAttribute("aria-label", "Focus");
  expect(firstName).not.toBe("Focus");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("region", { name: "Focus" }).getByRole("button", { name: /25 min/ }).click();
  await expect(page.locator(".timer-badge")).toContainText(/2[45]:\d\d/);
});
