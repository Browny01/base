// Drives Phase 2.5/3 features and captures screenshots for visual review.
import { chromium } from "@playwright/test";
const out = process.argv[2];
const theme = process.argv[3] ?? "dark";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to fetch") && !m.text().includes("CORS") && errors.push(m.text()));
const k = page.keyboard;
const shot = (n) => page.screenshot({ path: `${out}/${theme}-${n}.png` });
await page.goto("http://127.0.0.1:1421/");
await page.waitForSelector(".sidebar");

// Project with milestones and tasks.
await page.keyboard.press("g"); await page.keyboard.press("o");
await page.waitForSelector(".pane .empty, .projects-table");
await k.press("c");
await page.getByLabel("New project name").fill("Systemly launch");
await k.press("Enter");
await page.waitForSelector(".project-title");
await page.getByLabel("Milestone name").fill("Private beta");
await page.getByLabel("Milestone date").fill(new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10));
await page.getByLabel("Add milestone").click();
await page.getByLabel("Milestone name").fill("Public launch");
await page.getByLabel("Milestone date").fill(new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10));
await page.getByLabel("Add milestone").click();
await page.getByLabel("Target date").fill(new Date(Date.now() + 24 * 864e5).toISOString().slice(0, 10));
await page.getByRole("tab", { name: "Tasks" }).click();
await page.waitForSelector(".project-tasks");
await k.press("c");
for (const t of ["Write onboarding emails", "Fix billing webhook", "Record demo video"]) { await page.getByLabel("New task title").fill(t); await k.press("Enter"); }
await k.press("Escape");
await page.waitForTimeout(200);
await page.locator(".task-row").first().click();
await k.press("x");
await page.locator(".task-row", { hasText: "Fix billing" }).click();
await k.press("Control+Period");
await page.waitForTimeout(300);
await shot("project-tasks");
await page.getByRole("tab", { name: "Overview" }).click();
await page.waitForTimeout(300);
await shot("project-overview");
await page.getByRole("tab", { name: "Timeline" }).click();
await page.waitForTimeout(200);
await shot("project-timeline");
await k.press("Control+Period");

// Calendar: create an event by dragging, then month view.
await k.press("g"); await k.press("c");
await page.waitForSelector(".cal-cols");
const cols = await page.locator(".cal-cols").boundingBox();
const x = cols.x + (cols.width / 7) * 2.5;
await page.mouse.move(x, cols.y + 48 * 10 + 4);
await page.mouse.down();
await page.mouse.move(x, cols.y + 48 * 11.5, { steps: 5 });
await page.mouse.up();
await page.getByLabel("Event title").fill("Investor call");
await page.getByRole("button", { name: "Create event" }).click();
await page.locator(".cal-panel-task").first().dragTo(page.locator(".cal-cols"), { targetPosition: { x: (cols.width / 7) * 4.5, y: 48 * 14 } });
await page.waitForTimeout(300);
await shot("calendar-week");
await k.press("m");
await page.waitForTimeout(200);
await shot("calendar-month");

// Daily note, links, graph.
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await k.press("g"); await k.press("d");
await page.waitForSelector(".doc-prose");
await page.locator(".doc-prose").click();
await k.press("Control+End");
await k.type("Worked on [[Systemly");
await page.waitForTimeout(150);
await k.press("Enter");
await page.waitForTimeout(700);
await shot("daily");

// Editor blocks: columns, maths, bookmark, video.
await k.press("Control+Alt+n");
await page.getByLabel("Page title").fill("Research board");
await k.press("Enter");
await k.type("/2 col"); await page.waitForTimeout(100); await k.press("Enter");
await k.type("Left column notes");
await page.locator(".doc-prose .column").nth(1).click();
await k.type("Right column notes");
await page.locator(".doc-prose").click({ position: { x: 10, y: 400 } }).catch(() => {});
await k.press("Control+End");
await k.press("Enter");
await k.type("/equation"); await k.press("Enter");
await page.getByLabel("LaTeX").fill("\\int_0^1 x^2\\,dx = \\tfrac{1}{3}");
await page.waitForTimeout(150);
await shot("math-dialog");
await page.getByRole("button", { name: "Done" }).click();
await k.press("Control+End");
await k.type("/bookmark"); await k.press("Enter");
await page.getByLabel("Bookmark URL").fill("https://example.com/article");
await k.press("Enter");
await page.waitForTimeout(800);
await page.locator(".doc-prose").click({ position: { x: 5, y: 5 } });
await k.press("Control+End");
await k.type("/video"); await k.press("Enter");
await page.getByLabel("Bookmark URL").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
await k.press("Enter");
await page.waitForTimeout(800);
await shot("embeds");

// Graph and Home.
const blur = () => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await blur();
await k.press("g"); await k.press("g");
await page.waitForTimeout(1200);
await shot("graph");
await blur();
await k.press("g"); await k.press("h");
await page.waitForSelector(".widgets");
await page.locator(".pane-actions button", { hasText: /Today|Custom/ }).first().click();
await page.getByRole("menuitem", { name: "Business" }).click();
await page.waitForTimeout(300);
await shot("home-business");
await page.getByRole("button", { name: "Customize" }).click();
await page.waitForTimeout(200);
await shot("home-edit");
await browser.close();
console.log(errors.length ? errors.join("\n") : "no errors");
