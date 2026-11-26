// Drives the block editor and captures screenshots for visual review.
import { chromium } from "@playwright/test";
const out = process.argv[2];
const theme = process.argv[3] ?? "dark";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto("http://127.0.0.1:1421/");
await page.waitForSelector(".sidebar");
const k = page.keyboard;
// Target page to link to.
await k.press("Control+Alt+n");
await page.getByLabel("Page title").fill("Systemly roadmap");
await k.press("Enter");
await k.type("Ship the onboarding flow before the March launch.");
// Main page.
await k.press("Control+Alt+n");
await page.getByLabel("Page title").fill("Weekly review");
await k.press("Enter");
await k.type("/h2"); await k.press("Enter"); await k.type("This week");
await k.press("Enter");
await k.type("Progress on [[Systemly");
await page.waitForTimeout(150);
await page.screenshot({ path: `${out}/${theme}-link-picker.png` });
await k.press("Enter");
await k.type("is on track.");
await k.press("Enter");
await k.type("/check"); await page.waitForTimeout(100);
await page.screenshot({ path: `${out}/${theme}-slash.png` });
await k.press("Enter");
await k.type("Draft pricing page"); await k.press("Enter"); await k.type("Hire contractor");
await k.press("Enter"); await k.press("Enter");
await k.type("/callout"); await k.press("Enter"); await k.type("Remember to review cash flow on Friday.");
await k.press("Enter"); await k.press("Enter");
await k.type("/toggle"); await k.press("Enter"); await k.type("Notes from Monday");
await k.press("Enter"); await k.type("Hidden details live here.");
await k.press("Control+End");
await k.press("Enter");
await k.type("/table"); await k.press("Enter");
await k.type("Metric"); await k.press("Tab"); await k.type("Target"); await k.press("Tab"); await k.type("Actual");
await page.waitForTimeout(600);
await k.press("Control+Period");
await page.locator(".doc-prose h2").hover();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/${theme}-editor.png` });
// Select text for the bubble menu.
await page.locator(".doc-prose p").first().dblclick();
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}/${theme}-bubble.png` });
// Backlinks on the target page.
await page.locator(".wikilink").first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/${theme}-backlinks.png` });
// Content search.
await k.press("Control+k"); await k.type("onboarding"); await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/${theme}-search.png` });
await browser.close();
console.log(errors.length ? errors.join("\n") : "no errors");
