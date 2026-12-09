import { beforeEach, expect, it } from "vitest";
import { MemoryAdapter } from "@/data/memory";
import { addSubscription, createEvent, getRecord, initData, patchRecord, useData } from "@/data/store";
import { syncConnectedCalendar } from "@/modules/connectivity/calendars";

beforeEach(async () => initData(new MemoryAdapter()));

it("pulls Google events, pushes guarded edits, and pauses conflicting or unapproved deletions", async () => {
  const calendar = addSubscription("", "Fixture", { provider: "google" });
  const start = "2026-07-05T10:00:00Z";
  const end = "2026-07-05T11:00:00Z";
  let remote = { id: "provider-id", etag: '"1"', summary: "From provider", description: "",
    start: { dateTime: start }, end: { dateTime: end } };
  const requests: Array<Record<string, unknown>> = [];
  const request = async (_id: string, args: Record<string, unknown>) => {
    requests.push(args);
    if (args.kind === "list") return { body: JSON.stringify({ items: [remote] }), etag: null };
    if (args.kind === "update") {
      expect(args.revision).toBe(remote.etag);
      remote = { ...remote, ...args.event as object, etag: '"2"' };
      return { body: JSON.stringify(remote), etag: remote.etag };
    }
    return { body: "", etag: null };
  };

  await syncConnectedCalendar(calendar.id, false, false, request);
  const event = [...useData.getState().tables.events.values()].find((row) => row.calendarId === calendar.id)!;
  expect(event.title).toBe("From provider");
  patchRecord("events", event.id, { title: "From Base" });
  await syncConnectedCalendar(calendar.id, false, false, request);
  expect(remote.summary).toBe("From Base");
  expect(getRecord("events", event.id)?.remote?.revision).toBe('"2"');

  patchRecord("events", event.id, { title: "Edited here" });
  remote = { ...remote, etag: '"3"', summary: "Edited remotely" };
  expect(await syncConnectedCalendar(calendar.id, false, false, request)).toEqual([expect.stringContaining("provider version changed")]);
  expect(getRecord("events", event.id)?.title).toBe("Edited here");
  await syncConnectedCalendar(calendar.id, false, true, request);
  expect(getRecord("events", event.id)?.title).toBe("Edited remotely");

  patchRecord("events", event.id, { deletedAt: Date.now() });
  expect(await syncConnectedCalendar(calendar.id, false, false, request)).toEqual([expect.stringContaining("allow provider deletions")]);
  expect(requests.some((item) => item.kind === "delete")).toBe(false);
  await syncConnectedCalendar(calendar.id, true, false, request);
  expect(requests.at(-1)).toMatchObject({ kind: "delete", key: remote.id, revision: remote.etag });
});

it("uses a retry-stable Google event identifier in the provider alphabet", async () => {
  const calendar = addSubscription("", "Fixture", { provider: "google" });
  createEvent({ title: "Local event", calendarId: calendar.id, start: 1000, end: 2000 });
  const keys: string[] = [];
  const request = async (_id: string, args: Record<string, unknown>) => {
    if (args.kind === "list") return { body: '{"items":[]}', etag: null };
    keys.push((args.event as { id: string }).id);
    return { body: "{}", etag: null };
  };
  await syncConnectedCalendar(calendar.id, false, false, request);
  await syncConnectedCalendar(calendar.id, false, false, request);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toMatch(/^[0-9a-v]+$/);
  expect(keys[0]).toBe(keys[1]);
});
