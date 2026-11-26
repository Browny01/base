import { beforeEach, describe, expect, it } from "vitest";
import { exportIcs, parseIcs, zonedToUtc } from "@/domain/ics";
import { occurrencesBetween } from "@/domain/recurrence";
import { availableMinutes, plannedFor, workload } from "@/domain/planning";
import { atTime, minutesOfDay } from "@/domain/calendar";
import { occurrences } from "@/modules/calendar/events";
import { MemoryAdapter } from "@/data/memory";
import {
  initData, useData, createEvent, editOccurrence, deleteOccurrence, undo, createTask, addBlocker, removeBlocker, dependencyIndex,
  toggleTaskDone, importIcs, addSubscription, refreshCalendar, removeSubscription, createWorkspace, switchWorkspace, createProject,
  loadPortfolio, createArea, patchRecord, exportWorkspaceJson, importBackupJson, startFocus, runningEntry,
} from "@/data/store";
import type { CalendarEvent, Task } from "@/domain/types";

const ICS = [
  "BEGIN:VCALENDAR",
  "X-WR-CALNAME:Team",
  "BEGIN:VEVENT",
  "UID:standup@x",
  "DTSTART;TZID=America/New_York:20260302T090000",
  "DTEND;TZID=America/New_York:20260302T091500",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20260320T000000Z",
  "EXDATE;TZID=America/New_York:20260304T090000",
  "SUMMARY:Stand\\, up",
  "DESCRIPTION:Line one\\nLine two",
  "BEGIN:VALARM",
  "TRIGGER:-PT10M",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:standup@x",
  "RECURRENCE-ID;TZID=America/New_York:20260306T090000",
  "DTSTART;TZID=America/New_York:20260306T100000",
  "DTEND;TZID=America/New_York:20260306T101500",
  "SUMMARY:Stand-up (moved)",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:offsite@x",
  "DTSTART;VALUE=DATE:20260310",
  "DTEND;VALUE=DATE:20260313",
  "SUMMARY:Offsite with a very long title that needs folding because it is much longer than seventy-five octets",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:gone@x",
  "STATUS:CANCELLED",
  "DTSTART:20260301T100000Z",
  "SUMMARY:Cancelled",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICS", () => {
  it("converts zoned wall time across DST (New York, 2026-03-08)", () => {
    expect(new Date(zonedToUtc(2026, 3, 6, 9, 0, 0, "America/New_York")).toISOString()).toBe("2026-03-06T14:00:00.000Z");
    expect(new Date(zonedToUtc(2026, 3, 9, 9, 0, 0, "America/New_York")).toISOString()).toBe("2026-03-09T13:00:00.000Z");
  });
  it("parses events, rules, exdates, overrides, all-day spans and skips cancelled", () => {
    const r = parseIcs(ICS, "UTC");
    expect(r.name).toBe("Team");
    expect(r.events).toHaveLength(3);
    const s = r.events[0]!;
    expect(s.title).toBe("Stand, up");
    expect(s.notes).toBe("Line one\nLine two");
    expect(s.end - s.start).toBe(15 * 60_000);
    expect(s.recurrence).toMatchObject({ freq: "weekly", byWeekday: [1, 3, 5], until: expect.any(String) });
    expect(s.exdates).toHaveLength(1);
    expect(r.events[1]!.overrides?.uid).toBe("standup@x");
    const off = r.events[2]!;
    expect(off.allDay).toBe(true);
    expect([off.date, off.endDate]).toEqual(["2026-03-10", "2026-03-12"]);
  });
  it("exports valid, folded iCalendar that parses back", () => {
    const ev: CalendarEvent = {
      id: "e1", workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, title: "Review; plan, ship", notes: "a\nb", allDay: false,
      start: Date.UTC(2026, 0, 5, 10), end: Date.UTC(2026, 0, 5, 11), date: null, endDate: null, tz: "UTC",
      recurrence: { freq: "weekly", interval: 2, byWeekday: [1], from: "due", until: "2026-03-01" }, taskId: null, color: null,
    };
    const text = exportIcs([ev], "Mine");
    expect(text.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const back = parseIcs(text, "UTC").events[0]!;
    expect(back.title).toBe("Review; plan, ship");
    expect(back.notes).toBe("a\nb");
    expect(back.start).toBe(ev.start);
    expect(back.recurrence).toMatchObject({ freq: "weekly", interval: 2, byWeekday: [1], until: "2026-03-01" });
  });
});

describe("recurrence limits", () => {
  it("honours until, count and exdates", () => {
    const r = { freq: "daily" as const, interval: 1, from: "due" as const };
    expect(occurrencesBetween({ ...r, until: "2026-01-03" }, "2026-01-01", "2026-01-01", "2026-01-10")).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(occurrencesBetween({ ...r, count: 2 }, "2026-01-01", "2026-01-02", "2026-01-10")).toEqual(["2026-01-02"]);
    expect(occurrencesBetween(r, "2026-01-01", "2026-01-01", "2026-01-03", 500, ["2026-01-02"])).toEqual(["2026-01-01", "2026-01-03"]);
  });
});

describe("planning", () => {
  it("subtracts merged meetings from working hours and honours days off", () => {
    const hours = { start: 9 * 60, end: 17 * 60, days: [1, 2, 3, 4, 5] };
    const d = "2026-11-26"; // Thursday
    const busy = [{ start: atTime(d, 10 * 60), end: atTime(d, 11 * 60) }, { start: atTime(d, 10 * 60 + 30), end: atTime(d, 12 * 60) }, { start: atTime(d, 18 * 60), end: atTime(d, 19 * 60) }];
    expect(availableMinutes(d, hours, busy)).toBe(8 * 60 - 120);
    expect(availableMinutes("2026-11-28", hours, [])).toBe(0);
  });
  it("counts planned tasks and default estimates", () => {
    const t = (p: Partial<Task>): Task => ({ id: Math.random().toString(), workspaceId: "w", title: "x", notes: "", status: "todo", priority: 0, dueDate: null, startDate: null, someday: false, parentId: null, completedAt: null, sortKey: 0, createdAt: 0, updatedAt: 0, deletedAt: null, ...p });
    const list = [t({ dueDate: "2026-11-20", estimateMin: 60 }), t({ dueDate: "2026-11-26" }), t({ startDate: "2026-11-25" }), t({ dueDate: "2026-11-27" })];
    const today = plannedFor(list, "2026-11-26", true);
    expect(today).toHaveLength(3);
    expect(workload(today)).toEqual({ minutes: 120, unestimated: 2 });
    expect(plannedFor(list, "2026-11-27", false)).toHaveLength(1);
  });
});

describe("store: occurrences, dependencies, calendars, portfolio", () => {
  let adapter: MemoryAdapter;
  beforeEach(async () => {
    adapter = new MemoryAdapter();
    await initData(adapter);
  });
  const events = () => [...useData.getState().tables.events.values()].filter((e) => !e.deletedAt);
  const series = () => createEvent({ title: "Gym", start: atTime("2026-11-23", 7 * 60), end: atTime("2026-11-23", 8 * 60), recurrence: { freq: "daily", interval: 1, from: "due" } });

  it("edits one occurrence without touching the rest", () => {
    const ev = series();
    editOccurrence(ev, "2026-11-25", { title: "Gym (late)", start: atTime("2026-11-25", 18 * 60), end: atTime("2026-11-25", 19 * 60) }, "this", atTime("2026-11-25", 7 * 60));
    const occ = occurrences(events(), "2026-11-23", "2026-11-27");
    expect(occ).toHaveLength(5);
    const wed = occ.filter((o) => o.date === "2026-11-25");
    expect(wed).toHaveLength(1);
    expect(wed[0]!.ev.title).toBe("Gym (late)");
    expect(minutesOfDay(wed[0]!.start)).toBe(18 * 60);
    undo();
    expect(occurrences(events(), "2026-11-25", "2026-11-25")[0]!.ev.title).toBe("Gym");
  });
  it("splits a series at 'this and following' and deletes single occurrences", () => {
    const ev = series();
    editOccurrence(ev, "2026-11-26", { title: "Gym v2" }, "following", atTime("2026-11-26", 7 * 60));
    const occ = occurrences(events(), "2026-11-23", "2026-11-29");
    expect(occ.filter((o) => o.ev.title === "Gym")).toHaveLength(3);
    expect(occ.filter((o) => o.ev.title === "Gym v2").map((o) => o.date)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
    const v2 = occ.find((o) => o.ev.title === "Gym v2")!.ev;
    deleteOccurrence(v2, "2026-11-27", "this");
    expect(occurrences(events(), "2026-11-27", "2026-11-27")).toHaveLength(0);
  });
  it("tracks blockers and refuses cycles", () => {
    const a = createTask({ title: "a" });
    const b = createTask({ title: "b" });
    const c = createTask({ title: "c" });
    addBlocker(b.id, a.id); // a blocks b
    addBlocker(c.id, b.id); // b blocks c
    expect(() => addBlocker(a.id, c.id)).toThrow(/circular/);
    expect(dependencyIndex().blockedBy.get(b.id)).toEqual([a.id]);
    toggleTaskDone(a.id);
    expect(dependencyIndex().blockedBy.get(b.id)).toBeUndefined();
    removeBlocker(c.id, b.id);
    expect(dependencyIndex().blocking.get(b.id)).toBeUndefined();
  });
  it("imports .ics into your calendar and syncs subscriptions by UID", async () => {
    const r = importIcs(ICS);
    expect(r.imported).toBe(3);
    const cal = addSubscription("webcal://example.com/team.ics");
    expect(useData.getState().tables.calendars.get(cal.id)!.url).toBe("https://example.com/team.ics");
    await refreshCalendar(cal.id, async () => ICS);
    const subEvents = () => events().filter((e) => e.calendarId === cal.id);
    expect(subEvents()).toHaveLength(3);
    const firstIds = subEvents().map((e) => e.id).sort();
    // Second refresh: one event removed, others keep their ids.
    await refreshCalendar(cal.id, async () => ICS.replace(/BEGIN:VEVENT\r\nUID:offsite@x[\s\S]*?END:VEVENT\r\n/, ""));
    expect(subEvents()).toHaveLength(2);
    expect(subEvents().map((e) => e.id).every((id) => firstIds.includes(id))).toBe(true);
    await expect(refreshCalendar(cal.id, async () => "<html>")).rejects.toThrow(/iCalendar/);
    expect(useData.getState().tables.calendars.get(cal.id)!.lastError).toMatch(/iCalendar/);
    removeSubscription(cal.id);
    expect(subEvents()).toHaveLength(0);
  });
  it("loads a portfolio across workspaces and keeps areas through backup", async () => {
    const area = createArea("Health");
    const p = createProject({ name: "Run a marathon" });
    patchRecord("projects", p.id, { areaId: area.id });
    createTask({ title: "Long run", projectId: p.id });
    const first = useData.getState().activeWorkspaceId!;
    const ws = await createWorkspace("Business");
    await switchWorkspace(ws.id);
    createProject({ name: "Launch" });
    const portfolio = await loadPortfolio();
    expect(portfolio.map((e) => e.projects.map((x) => x.name)).flat().sort()).toEqual(["Launch", "Run a marathon"]);
    expect(portfolio.find((e) => e.workspace.id === first)!.progress.get(p.id)!.total).toBe(1);
    await switchWorkspace(first);
    const [copy] = await importBackupJson(await exportWorkspaceJson());
    await switchWorkspace(copy!.id);
    const rp = [...useData.getState().tables.projects.values()].find((x) => x.name === "Run a marathon")!;
    expect(useData.getState().tables.areas.get(rp.areaId!)!.name).toBe("Health");
  });
  it("starts focus sessions with a planned length", () => {
    startFocus(25);
    expect(runningEntry()!.plannedMin).toBe(25);
  });
});
