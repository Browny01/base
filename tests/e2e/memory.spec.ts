import { expect, test, type Page } from "@playwright/test";

async function desktopFixture(page: Page, provider: "google" | "caldav" = "google") {
  await page.addInitScript((provider) => {
    const workspace = { id: "memoryfixture00000001", name: "Memory fixture", color: "#555", sortKey: 1, createdAt: 0, updatedAt: 0, archivedAt: null };
    type Row = { id: string; source: string; account: string; title: string; thread: string; externalId: string; author: string; body: string; sentAt: number | null; evidence?: string };
    const rows: Row[] = [];
    const collections: { id: string; name: string; count: number }[] = [];
    const member = new Set<string>();
    const grants: { id: string; url: string; collection: string }[] = [];
    const calendar = { id: "calendarfixture00001", workspaceId: workspace.id, name: "Team calendar", provider, color: "#555", visible: true, lastSyncedAt: null, url: null, lastError: null, createdAt: 0, updatedAt: 0, deletedAt: null };
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, args: Record<string, unknown> = {}) => {
          if (command === "db_list_workspaces") return [workspace];
          if (command === "db_list" && args.table === "calendars") return [calendar];
          if (command === "db_list" || command === "backup_list") return [];
          if (command === "connectivity_calendar") {
            if (args.id !== calendar.id || (args.action as { kind: string }).kind !== "list") throw new Error("Expected a read-only calendar list.");
            if (provider === "google") return { etag: null, body: JSON.stringify({ items: [{ id: "review", etag: "v1", summary: "Quarterly review", description: "Bring budget notes", start: { dateTime: "2026-12-01T09:00:00Z" }, end: { dateTime: "2026-12-01T10:00:00Z" } }] }) };
            return { etag: null, body: `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/team/review.ics</d:href><d:propstat><d:prop><d:getetag>v1</d:getetag><c:calendar-data>${[
              "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:review", "SUMMARY:Quarterly review", "DESCRIPTION:Bring budget notes", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "END:VEVENT", "END:VCALENDAR",
            ].join("\n")}</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>` };
          }
          if (command === "memory_summary") {
            const sources = [...new Map(rows.map((row) => [row.source + row.account, { source: row.source, account: row.account, count: rows.filter((item) => item.source === row.source && item.account === row.account).length }])).values()];
            return { sources, collections };
          }
          if (command === "memory_search") {
            const filters = args.filters as { source?: string; collection?: string; query?: string };
            const query = filters.query?.toLowerCase().replaceAll('"', "") ?? "";
            return rows.filter((row) => (!filters.source || row.source === filters.source) &&
              (!filters.collection || member.has(row.id)) && (row.body.toLowerCase().includes(query) || row.title.toLowerCase().includes(query)))
              .map((row) => ({ ...row, excerpt: row.body }));
          }
          if (command === "memory_import") {
            let added = 0;
            for (const record of args.rows as Row[]) {
              if (rows.some((row) => row.source === record.source && row.externalId === record.externalId)) continue;
              const id = record.externalId.length === 64 ? record.externalId : record.externalId.padEnd(32, "a");
              rows.push({ ...record, id }); added++;
            }
            return added;
          }
          if (command === "memory_thread") {
            const item = rows.find((row) => row.id === args.id)!;
            return { item: { ...item, excerpt: item.body }, total: 1, context: [], files: [], collections: member.has(item.id) ? ["research"] : [] };
          }
          if (command === "memory_collection") {
            collections.push({ id: "research", name: String(args.name), count: 0 });
            return "research";
          }
          if (command === "memory_membership") {
            if (args.include) member.add(String(args.id)); else member.delete(String(args.id));
            collections[0]!.count = member.size;
          }
          if (command === "memory_promote") {
            const id = "1".repeat(32);
            rows.push({ ...rows[0]!, id, title: String(args.title), body: String(args.body), source: "approved", evidence: String(args.evidence) });
            return id;
          }
          if (command === "memory_grants") return { grants, audit: [] };
          if (command === "memory_grant") {
            const grant = { id: "grant", collection: "research", url: "http://127.0.0.1:8989/mcp" };
            grants.push(grant);
            return { ...grant, token: "synthetic-token" };
          }
          if (command === "memory_revoke") grants.length = 0;
          return null;
        },
      },
    });
  }, provider);
}

test("desktop Library previews two export types and promotes cited evidence", async ({ page }) => {
  await desktopFixture(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Memory", exact: true }).click();

  async function importFile(name: string, content: string, source: string) {
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import into Memory" });
    await dialog.getByRole("combobox", { name: "Source", exact: true }).selectOption(source);
    await dialog.getByLabel("Account label").fill("Fixture");
    await dialog.getByLabel("Select files to preview").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(content) });
    await expect(dialog.getByText("1 records ready")).toBeVisible();
    await dialog.getByRole("button", { name: "Import to library" }).click();
    await expect(dialog).toHaveCount(0);
  }

  await importFile("conversations.json", JSON.stringify([{
    id: "thread", title: "Launch discussion", current_node: "aaa", mapping: {
      aaa: { parent: null, message: { id: "abcdef", author: { role: "user" }, content: { parts: ["Invite the launch group on Tuesday"] } } },
    },
  }]), "chatgpt");
  await importFile("mail.eml", "From: fixture@example.com\r\nSubject: Launch mail\r\nMessage-ID: <fixture@example.com>\r\n\r\nTell the launch group about Tuesday.", "mail");

  await page.getByRole("searchbox", { name: "Search memory" }).fill('"launch group"');
  const results = page.getByRole("region", { name: "Memory search results" });
  await expect(results.getByText("Launch discussion")).toBeVisible();
  await expect(results.getByText("Launch mail")).toBeVisible();
  await results.getByRole("button", { name: /Launch discussion/ }).click();
  const detail = page.getByRole("region", { name: "Memory source detail" });
  await expect(detail.getByText("Invite the launch group on Tuesday")).toBeVisible();

  await page.getByRole("button", { name: "New collection" }).click();
  await page.getByRole("dialog", { name: "New collection" }).getByLabel("Name").fill("Launch research");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByRole("button", { name: "All items" }).click();
  await results.getByRole("button", { name: /Launch discussion/ }).click();
  await detail.getByText("Collection membership").click();
  await detail.getByRole("checkbox", { name: "Launch research" }).check();
  await page.getByRole("button", { name: "Agent access" }).click();
  const access = page.getByRole("dialog", { name: "Memory agent access" });
  await access.getByRole("combobox", { name: "Collection", exact: true }).selectOption("research");
  await access.getByRole("button", { name: "Grant read access" }).click();
  await expect(access.getByText("synthetic-token")).toBeVisible();
  await access.getByRole("button", { name: "Revoke" }).click();
  await expect(access.getByText("synthetic-token")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await detail.getByRole("button", { name: "Promote to memory" }).click();
  const promotion = page.getByRole("dialog", { name: "Promote to memory" });
  await promotion.getByLabel("Title", { exact: true }).fill("Launch invitation");
  await promotion.getByRole("button", { name: "Approve memory" }).click();
  await expect(detail.getByRole("heading", { name: "Launch invitation" })).toBeVisible();
  await detail.getByRole("button", { name: "Open original evidence" }).click();
  await expect(detail.getByRole("heading", { name: "Launch discussion" })).toBeVisible();
});

for (const provider of ["google", "caldav"] as const) test(`refreshes ${provider} without writing to the provider or duplicating snapshots`, async ({ page }) => {
  await desktopFixture(page, provider);
  await page.goto("/");
  await page.getByRole("button", { name: "Memory", exact: true }).click();

  async function refresh() {
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import into Memory" });
    await dialog.getByRole("combobox", { name: "Source", exact: true }).selectOption("calendar");
    await dialog.getByLabel("Account label").fill("Team");
    await dialog.getByRole("combobox", { name: "Connected calendar" }).selectOption({ label: "Team calendar" });
    await dialog.getByRole("button", { name: "Preview connected calendar" }).click();
    await expect(dialog.getByText("Quarterly review", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Import to library" }).click();
    await expect(dialog).toHaveCount(0);
  }

  await refresh();
  await expect(page.getByRole("status").filter({ hasText: "1 added" })).toBeVisible();
  await refresh();
  await expect(page.getByRole("status").filter({ hasText: "1 already in the library" })).toBeVisible();
  const results = page.getByRole("region", { name: "Memory search results" });
  await expect(results.getByRole("button", { name: /Quarterly review/ })).toHaveCount(1);
});
