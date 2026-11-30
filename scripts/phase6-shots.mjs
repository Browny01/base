// People, learning, finance, resources, insights — screenshots for review.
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
const wait = (ms = 150) => page.waitForTimeout(ms);
await page.goto("http://localhost:1421/");
await page.waitForSelector(".sidebar");

// People
await go("e", ".view-toolbar");
await shot("people-empty");
for (const [name, kind] of [["Acme Corp", "organisation"], ["Globex", "organisation"]]) {
  await page.locator(".view-toolbar").getByRole("tab", { name: "Organisations", exact: true }).click();
  await k.press("c");
  await page.getByLabel("New organisation name").fill(name);
  await k.press("Control+Enter");
  await k.press("Escape");
  void kind;
}
await page.locator(".view-toolbar").getByRole("tab", { name: "People", exact: true }).click();
for (const name of ["Ada Lovelace", "Grace Hopper", "Linus Torvalds"]) {
  await k.press("c");
  await page.getByLabel("New person name").fill(name);
  await k.press("Control+Enter");
  await k.press("Escape");
}
await page.locator(".mod-row", { hasText: "Ada Lovelace" }).click();
await page.waitForSelector(".mod-person-head");
await page.getByLabel("Role").fill("Lead engineer");
await page.getByLabel("Role").press("Enter");
await page.locator(".mod-detail", { hasText: "Organisation" }).getByRole("button").click();
await page.getByRole("menuitem", { name: "Acme Corp" }).click();
await page.getByLabel("Email").fill("ada@example.com");
await page.getByLabel("Email").press("Enter");
await page.getByRole("button", { name: "Client", exact: true }).click();
await page.getByLabel("What happened").fill("Kickoff: scoped the analytics engine");
await page.getByRole("button", { name: "Log", exact: true }).click();
await page.locator(".mod-logform").getByRole("button", { name: "Call" }).click();
await page.getByLabel("What happened").fill("Follow-up call about pricing");
await page.locator(".mod-logform").getByLabel("Date").fill("2026-11-24");
await page.getByRole("button", { name: "Log", exact: true }).click();
await page.getByRole("button", { name: "Next week" }).click();
await page.getByLabel("Follow-up note").fill("Send the proposal");
await page.getByLabel("Follow-up note").press("Enter");
await page.getByLabel(/Add a task for/).fill("Draft proposal");
await page.getByLabel(/Add a task for/).press("Enter");
await page.getByRole("button", { name: "Add", exact: true }).click();
await page.getByLabel("New opportunity name").fill("Analytics engine build");
await k.press("Enter");
await wait();
await shot("person");
await go("e", ".view-toolbar");
await wait();
await shot("people");
await page.locator(".view-toolbar").getByRole("tab", { name: "Pipeline", exact: true }).click();
await wait();
await shot("pipeline");

// Learning
await go("s", ".view-toolbar");
await shot("learning-empty");
await page.locator(".view-toolbar").getByRole("tab", { name: "Skills & interests", exact: true }).click();
for (const name of ["Spanish", "Rust", "Public speaking"]) {
  await k.press("c");
  await page.getByLabel("New skill name").fill(name);
  await k.press("Enter");
  await k.press("Escape");
}
await page.locator(".mod-row", { hasText: "Spanish" }).getByRole("radio", { name: "Novice" }).click();
await page.locator(".mod-row", { hasText: "Rust" }).getByRole("radio", { name: "Intermediate" }).click();
await page.locator(".mod-row", { hasText: "Spanish" }).locator(".mod-name").click();
await page.waitForSelector("[aria-label=\"New roadmap step\"]");
for (const step of ["Learn the past tense", "Watch a film without subtitles", "Hold a 10-minute conversation"]) {
  await page.getByLabel("New roadmap step").fill(step);
  await page.getByLabel("New roadmap step").press("Enter");
}
await page.locator(".mod-step").first().getByRole("checkbox").click();
await page.locator(".mod-step").nth(1).getByRole("button", { name: /Practice task/ }).click();
await page.getByRole("button", { name: "New", exact: true }).click();
await page.getByLabel("New library item title").fill("Short Stories in Spanish — Olly Richards");
await k.press("Enter");
await k.press("Escape");
await wait();
await shot("skill");
await go("s", ".view-toolbar");
await page.locator(".view-toolbar").getByRole("tab", { name: "Library", exact: true }).click();
for (const t of ["The Rust Programming Language — Klabnik", "Talk Like TED — Carmine Gallo"]) {
  await k.press("c");
  await page.getByLabel("New library item title").fill(t);
  await k.press("Enter");
  await k.press("Escape");
}
await page.locator(".mod-row", { hasText: "Rust Programming" }).locator(".mod-name").click();
await page.getByRole("dialog").getByLabel("Status").selectOption("active");
await page.getByLabel("Progress", { exact: true }).fill("180");
await page.getByLabel("Total").fill("560");
await page.getByRole("button", { name: "Done" }).click();
await wait();
await shot("library");
await page.locator(".view-toolbar").getByRole("tab", { name: "Dashboard", exact: true }).click();
await wait();
await shot("learning");

// Finance
await go("f", ".view-toolbar");
await shot("finance-empty");
await page.locator(".view-toolbar").getByRole("tab", { name: "Accounts & settings", exact: true }).click();
for (const [name, type] of [["Everyday", "checking"], ["Savings", "savings"], ["Visa", "credit"]]) {
  await page.getByLabel("New account name").fill(name);
  await page.getByLabel("New account type").selectOption(type);
  await page.getByRole("button", { name: "Add account" }).click();
}
await page.getByLabel("Opening balance of Everyday").fill("4200");
await page.getByLabel("Opening balance of Everyday").press("Enter");
await page.getByLabel("Opening balance of Savings").fill("12000");
await page.getByLabel("Opening balance of Savings").press("Enter");
await page.getByLabel("New savings goal").fill("Emergency fund");
await page.getByLabel("Savings target").fill("20000");
await page.getByLabel("Savings target").press("Enter");
await wait();
await shot("accounts");
await page.locator(".view-toolbar").getByRole("tab", { name: "Transactions", exact: true }).click();
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const txns = [
  ["income", "Employer", "5200", "Salary", 25], ["expense", "Landlord", "1850", "Housing", 24], ["expense", "Market", "86.40", "Groceries", 20],
  ["expense", "Café", "4.50", "Dining", 3], ["expense", "Metro", "62", "Transport", 12], ["expense", "Figma", "15", "Software", 9],
  ["expense", "Market", "112.15", "Groceries", 5], ["expense", "Bistro", "48.20", "Dining", 2], ["income", "Client invoice", "1400", "Business income", 6],
  ["expense", "Power co", "94.30", "Utilities", 15], ["expense", "Bookshop", "32", "Education", 7],
];
for (const [kind, payee, amt, cat, ago] of txns) {
  await page.locator(".mod-addtxn").getByRole("button", { name: kind === "income" ? "Income" : "Expense", exact: true }).click();
  await page.getByLabel("Date", { exact: true }).fill(day(ago));
  await page.getByLabel("Payee").fill(payee);
  await page.getByLabel("Amount", { exact: true }).fill(amt);
  await page.getByLabel("Category").fill(cat);
  await page.getByLabel("Amount", { exact: true }).press("Enter");
}
await wait();
await shot("transactions");
await page.locator(".view-toolbar").getByRole("tab", { name: "Budgets", exact: true }).click();
for (const [cat, amt] of [["Groceries", "400"], ["Dining", "150"], ["Transport", "120"]]) {
  await page.getByLabel("Budget category").fill(cat);
  await page.getByLabel("Monthly limit").fill(amt);
  await page.getByLabel("Monthly limit").press("Enter");
}
await wait();
await shot("budgets");
await page.locator(".view-toolbar").getByRole("tab", { name: "Recurring", exact: true }).click();
for (const [name, amt] of [["Netflix", "15.49"], ["Spotify", "11.99"], ["Gym", "45"]]) {
  await page.getByLabel("Recurring name").fill(name);
  await page.getByLabel("Recurring amount").fill(amt);
  await page.getByLabel("Recurring amount").press("Enter");
}
await wait();
await shot("recurring");
await page.locator(".view-toolbar").getByRole("tab", { name: "Overview", exact: true }).click();
await wait(300);
await shot("finance");

// Resources
await go("r", ".view-toolbar");
await shot("resources-empty");
await page.locator('input[type="file"][aria-label="Upload files"]').setInputFiles([
  { name: "Q3 research notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Q3 research\n\n- Interview 12 users\n- Pricing page test\n") },
  { name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" rx="24" fill="#5e7cf0"/><circle cx="60" cy="60" r="28" fill="#fff"/></svg>') },
]);
await wait(300);
await k.press("c");
await page.getByLabel("New link URL").fill("https://www.rust-lang.org/learn");
await k.press("Enter");
await page.getByRole("button", { name: "Snippet", exact: true }).click();
await page.getByLabel("Code").fill("export const sum = (xs: number[]) =>\n  xs.reduce((a, b) => a + b, 0);");
await page.getByRole("textbox", { name: "Title", exact: true }).fill("sum helper");
await page.getByRole("textbox", { name: "Title", exact: true }).press("Enter");
await page.getByLabel("Add a tag").fill("typescript");
await page.getByLabel("Add a tag").press("Enter");
await wait();
await shot("resource");
await go("r", ".view-toolbar");
await wait(300);
await shot("resources");

// Time for insights
await page.evaluate(() => document.activeElement?.blur?.());
await go("n", ".view-toolbar");
await wait(300);
await shot("insights");

await go("h", ".home");
await wait(200);
await shot("home");
console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no errors");
await browser.close();
