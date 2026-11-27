// Databases: starters, table editing, board, calendar, timeline, chart, tree, record page, embed — screenshots for review.
import { chromium } from "@playwright/test";
const [out, theme = "dark"] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const k = page.keyboard;
const shot = (n) => page.screenshot({ path: `${out}/${theme}-${n}.png` });
const go = async (key, sel) => { await page.evaluate(() => document.activeElement?.blur?.()); await k.press("g"); await k.press(key); await page.waitForSelector(sel); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
await page.goto("http://127.0.0.1:1421/");
await page.waitForSelector(".sidebar");

// Starter database with data typed through the table.
await go("a", ".db-home");
await shot("databases-empty");
await page.getByRole("button", { name: /Reading list/ }).click();
await page.waitForSelector(".db-table");
const books = [
  ["Thinking, Fast and Slow", "Daniel Kahneman", "Finished", 5, "Science", 499, day(-40)],
  ["The Pragmatic Programmer", "Hunt & Thomas", "Reading", 4, "Business", 352, ""],
  ["Dune", "Frank Herbert", "To read", 0, "Fiction", 688, ""],
  ["Sapiens", "Yuval Noah Harari", "Finished", 4, "History", 443, day(-12)],
  ["Deep Work", "Cal Newport", "Finished", 3, "Business", 296, day(-3)],
];
for (const [title, author, status, rating, genre, pages, date] of books) {
  await page.getByRole("button", { name: "New record" }).click();
  await page.waitForSelector(".db-input");
  await k.type(title);
  await k.press("Tab");
  await k.type(author);
  await k.press("Enter");
  const row = page.locator(".db-row", { hasText: title });
  await row.getByRole("button", { name: "Edit Status" }).click();
  await page.getByRole("option", { name: status, exact: true }).click();
  await k.press("Escape");
  if (rating) await row.getByRole("radio", { name: `${rating} of 5` }).click();
  await row.getByRole("button", { name: "Edit Genre" }).click();
  await page.getByRole("option", { name: genre, exact: true }).click();
  await k.press("Escape");
  await row.getByRole("button", { name: "Edit Pages" }).click();
  await k.type(String(pages));
  await k.press("Enter");
  if (date) {
    await row.getByRole("button", { name: "Edit Finished on" }).click();
    await page.getByLabel("Finished on", { exact: true }).fill(date);
    await k.press("Escape");
  }
}
await page.waitForTimeout(200);
await shot("table");

// Formula column.
await page.getByRole("button", { name: "Add property" }).first().click();
await page.getByLabel("New property name").fill("Length");
await page.locator(".db-type-grid .menu-item", { hasText: "Formula" }).click();
await page.locator(".db-formula-preview").click();
await page.getByRole("textbox", { name: "Formula" }).fill('if(prop("Pages") > 450, "Long", "Short")');
await page.waitForTimeout(100);
await shot("formula-editor");
await page.getByRole("button", { name: "Save formula" }).click();
await k.press("Escape");
await page.waitForTimeout(150);
await shot("table-formula");

await page.getByRole("tab", { name: /By status/ }).click();
await page.waitForTimeout(150);
await shot("board");
await page.getByRole("tab", { name: /Genres/ }).click();
await page.waitForTimeout(150);
await shot("chart-donut");

// Record page.
await page.getByRole("tab", { name: /All books/ }).click();
await page.locator(".db-row", { hasText: "Dune" }).getByRole("button", { name: /Open Dune/ }).click();
await page.waitForSelector(".db-record");
await page.locator(".db-record-start").click();
await page.waitForSelector(".doc-prose");
await k.type("Recommended by a friend. Start with the appendix maps.");
await page.waitForTimeout(500);
await shot("record");

// Content calendar starter: calendar and timeline.
await go("a", ".db-home");
await page.getByRole("button", { name: /Content calendar/ }).click();
await page.waitForSelector(".db-cal");
for (const [i, t] of ["Launch post", "Q3 newsletter", "Tutorial video", "Case study"].entries()) {
  await page.locator(".db-cal-day").nth(9 + i * 4).hover();
  await page.locator(".db-cal-day").nth(9 + i * 4).locator(".db-cal-add").click();
  await page.waitForSelector(".db-record");
  await page.getByLabel("Record title").fill(t);
  await page.getByLabel("Record title").press("Enter");
  await k.press("Alt+ArrowLeft");
  await page.waitForSelector(".db-cal");
}
await page.waitForTimeout(150);
await shot("calendar");
await page.getByRole("button", { name: "Add view" }).click();
await page.getByRole("menuitem", { name: "Timeline" }).click();
await page.waitForTimeout(200);
await shot("timeline");

// Expenses: currency and bar chart.
await go("a", ".db-home");
await page.getByRole("button", { name: /Expenses/ }).click();
await page.waitForSelector(".db-table");
for (const [item, amt, cat] of [["Figma seat", "15", "Software"], ["Train to Berlin", "89.90", "Travel"], ["Monitor", "349", "Equipment"], ["Team lunch", "64.20", "Food"], ["Linear", "8", "Software"]]) {
  await page.getByRole("button", { name: "New record" }).click();
  await page.waitForSelector(".db-input");
  await k.type(item);
  await k.press("Tab");
  await k.type(amt);
  await k.press("Tab");
  await k.press("Escape");
  const row = page.locator(".db-row", { hasText: item });
  await row.getByRole("button", { name: "Edit Category" }).click();
  await page.getByRole("option", { name: cat }).click();
  await k.press("Escape");
  await row.getByRole("button", { name: "Edit Date" }).click();
  await page.getByLabel("Date", { exact: true }).fill(day(-Math.floor(Math.random() * 40)));
  await k.press("Escape");
}
await page.waitForTimeout(150);
await shot("expenses");
await page.getByRole("tab", { name: /By category/ }).click();
await page.waitForTimeout(150);
await shot("chart-bar");

// Embed in a page.
await go("p", ".view-toolbar");
await k.press("c");
await page.waitForSelector(".doc-prose");
await page.getByLabel("Page title").fill("Reading notes");
await page.locator(".doc-prose").click();
await k.type("/linked view: reading");
await page.waitForTimeout(200);
await k.press("Enter");
await page.waitForSelector(".db-embed .db-table");
await page.waitForTimeout(300);
await shot("embed");

await go("a", ".db-home");
await shot("databases");
console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no errors");
await browser.close();
