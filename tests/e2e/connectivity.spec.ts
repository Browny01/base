import { Buffer } from "node:buffer";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

async function portability(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Import & export", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Import & export" })).toBeVisible();
}

test("imports a vault and restores pages, linked records, and attachments from a portable ZIP", async ({ page, browser }) => {
  await portability(page);
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 3;
    return canvas.toDataURL().split(",")[1]!;
  });
  const archive = zipSync({
    "Home.md": strToU8("# Overview\n\n[[Team/Notes|Team notes]]\n\n![Fixture](media/icon.png)"),
    "Team/Notes.md": strToU8("A **formatted** note."),
    "media/icon.png": new Uint8Array(Buffer.from(image, "base64")),
    "Projects.csv": strToU8("Name,Status\nExample,Active\n"),
    "Contacts.vcf": strToU8("BEGIN:VCARD\nVERSION:3.0\nFN:Sample Person\nEMAIL:sample@example.test\nEND:VCARD\n"),
    "Agenda.ics": strToU8("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:sample-event\r\nDTSTART:20260704T080000Z\r\nDTEND:20260704T090000Z\r\nSUMMARY:Sample event\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"),
  });
  await page.locator('.settings-content input[type="file"]').first().setInputFiles({
    name: "vault.zip", mimeType: "application/zip", buffer: Buffer.from(archive),
  });
  await expect(page.getByText("6 items imported.")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export ZIP" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const exported = unzipSync(Buffer.concat(chunks));
  const snapshot = JSON.parse(strFromU8(exported["base-workspace.json"]!)).workspaces[0];
  const home = snapshot.pages.find((item: { title: string }) => item.title === "Home");
  const notes = snapshot.pages.find((item: { title: string }) => item.title === "Notes");
  expect(home.content).toContain("Team notes");
  expect(snapshot.relations).toEqual(expect.arrayContaining([expect.objectContaining({ fromId: home.id, toId: notes.id })]));
  expect(snapshot.people).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Sample Person" })]));
  expect(snapshot.events).toEqual(expect.arrayContaining([expect.objectContaining({ title: "Sample event" })]));
  expect(Object.keys(exported).some((key) => /^attachments\/[a-f0-9]{64}$/.test(key))).toBe(true);

  await page.goto(`/?workspace=${snapshot.workspace.id}&page=${home.id}`);
  await expect(page.getByRole("textbox", { name: "Page title" })).toHaveValue("Home");

  const context = await browser.newContext();
  try {
    const restored = await context.newPage();
    await portability(restored);
    await restored.locator('.settings-content input[type="file"]').first().setInputFiles({
      name: "restore.base.zip", mimeType: "application/zip", buffer: Buffer.concat(chunks),
    });
    await expect(restored.getByText("1 items imported.")).toBeVisible();
    await restored.getByRole("button", { name: "Switch workspace" }).click();
    await restored.getByRole("menuitem", { name: /Personal \(imported/ }).click();
    await restored.locator(".sidebar").getByRole("button", { name: /^Home Add subpage$/ }).click();
    await expect(restored.getByRole("textbox", { name: "Page title" })).toHaveValue("Home");
    await expect(restored.getByRole("img", { name: "Fixture" })).toBeVisible();
  } finally { await context.close(); }
});

test("reports unsafe archive paths and exposes provider status in the browser", async ({ page }) => {
  await portability(page);
  const archive = zipSync({ "../outside.md": strToU8("# Unsafe") });
  await page.locator('.settings-content input[type="file"]').first().setInputFiles({
    name: "unsafe.zip", mimeType: "application/zip", buffer: Buffer.from(archive),
  });
  await expect(page.getByRole("alert")).toContainText("unsafe");
  await page.getByRole("button", { name: "Integrations", exact: true }).click();
  for (const section of ["External calendars", "Bridge & MCP", "AI writing assistant"]) {
    await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
  }
  await expect(page.getByText("The local MCP service is available in the desktop app.")).toBeVisible();
});
