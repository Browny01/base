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

test("projects: create, add tasks, progress rolls up, keyboard works", async ({ page }) => {
  const errors = await boot(page);
  await go(page, "o", ".pane .empty, .projects-table");
  await page.keyboard.press("c");
  await page.getByLabel("New project name").fill("Website relaunch");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Project name")).toHaveValue("Website relaunch");
  await page.getByRole("tab", { name: "Tasks" }).click();
  await page.waitForSelector(".project-tasks");
  await page.keyboard.press("c");
  for (const t of ["Wireframes", "Copy"]) {
    await page.getByLabel("New task title").fill(t);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("Escape");
  await page.locator(".task-row", { hasText: "Wireframes" }).click();
  await page.keyboard.press("x");
  await expect(page.locator(".project-progress")).toContainText("50%");
  await expect(page.locator(".sidebar .nav-item", { hasText: "Website relaunch" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("calendar: drag to create an event, drop a task to time-block it", async ({ page }) => {
  await boot(page);
  await go(page, "c", ".cal-cols");
  const cols = (await page.locator(".cal-cols").boundingBox())!;
  const x = cols.x + (cols.width / 7) * 1.5;
  await page.mouse.move(x, cols.y + 48 * 9 + 4);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 48 * 10.5, { steps: 4 });
  await page.mouse.up();
  await page.getByLabel("Event title").fill("Design review");
  await page.getByRole("button", { name: "Create event" }).click();
  const ev = page.locator(".cal-event", { hasText: "Design review" });
  await expect(ev).toBeVisible();
  await expect(ev).toContainText("9:00");
  const task = page.locator(".cal-panel-task").first();
  const title = (await task.locator(".truncate").first().innerText()).trim();
  await task.dragTo(page.locator(".cal-cols"), { targetPosition: { x: (cols.width / 7) * 3.5, y: 48 * 13 } });
  await expect(page.locator(".cal-event[data-task]", { hasText: title.slice(0, 12) })).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.locator(".cal-month-ev", { hasText: "Design review" })).toBeVisible();
  await page.reload();
  await page.waitForSelector(".cal-month, .cal-cols");
  await expect(page.getByText("Design review").first()).toBeVisible();
});

test("recurring task creates the next occurrence on completion", async ({ page }) => {
  await boot(page);
  await go(page, "t", ".view-toolbar");
  await page.keyboard.press("c");
  await page.getByLabel("New task title").fill("Weekly invoice run");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Period");
  await page.locator(".inspector").getByRole("button", { name: /Doesn't repeat/ }).click();
  await page.getByRole("menuitem", { name: /^Weekly on/ }).click();
  await page.locator(".task-row", { hasText: "Weekly invoice run" }).locator(".check").click();
  await page.getByRole("tab", { name: "Upcoming" }).click();
  await expect(page.locator(".task-row", { hasText: "Weekly invoice run" })).toBeVisible();
});

test("daily note opens for today and Home layout persists", async ({ page }) => {
  await boot(page);
  await go(page, "d", ".doc-prose");
  await expect(page.getByLabel("Page title")).toHaveValue(/\w+day, /);
  await go(page, "h", ".widgets");
  await page.locator(".pane-actions button", { hasText: /Today|Custom/ }).first().click();
  await page.getByRole("menuitem", { name: "Weekly review" }).click();
  await expect(page.getByRole("region", { name: "This week" })).toBeVisible();
  await page.getByRole("button", { name: "Customize" }).click();
  await page.getByRole("region", { name: "Time tracked" }).getByLabel("Remove widget").click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await page.waitForSelector(".widgets");
  await expect(page.getByRole("region", { name: "Time tracked" })).toHaveCount(0);
  await expect(page.locator(".pane-actions")).toContainText("Custom");
});

test("editor: columns, YouTube paste, bookmark fallback, version history menu", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Control+Alt+n");
  await page.getByLabel("Page title").fill("Embeds");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/2 col");
  await page.keyboard.press("Enter");
  await page.keyboard.type("left");
  await expect(page.locator(".doc-prose .column").first()).toHaveText("left");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  // Paste a YouTube URL into an empty line.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "https://youtu.be/dQw4w9WgXcQ");
    document.querySelector(".doc-prose")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator(".video .video-facade")).toBeVisible();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("/bookmark");
  await page.keyboard.press("Enter");
  await page.getByLabel("Bookmark URL").fill("https://invalid.example.test/");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Bookmark title")).toHaveValue("invalid.example.test", { timeout: 15_000 });
  await page.getByLabel("Bookmark title").fill("My custom title");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Version history" }).click();
  await expect(page.getByRole("dialog", { name: "Version history" })).toBeVisible();
});

test("graph and page filters", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Control+Alt+n");
  await page.getByLabel("Page title").fill("Hub");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[[Welcome");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  await go(page, "g", ".force-graph");
  await expect(page.locator(".graph-legend")).toContainText("2 pages");
  await go(page, "p", ".view-toolbar");
  await page.getByRole("tab", { name: "Orphans" }).click();
  await expect(page.locator(".page-row", { hasText: "Hub" })).toHaveCount(0);
});

test("timer runs from a task and shows in the tab bar", async ({ page }) => {
  await boot(page);
  await go(page, "t", ".task-row");
  await page.locator(".task-row").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Start timer" }).click();
  await expect(page.locator(".timer-badge")).toBeVisible();
  await page.getByLabel("Stop timer").click();
  await expect(page.locator(".timer-badge")).toHaveCount(0);
});
