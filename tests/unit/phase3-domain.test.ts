import { describe, expect, it } from "vitest";
import { describeRecurrence, nextOccurrence, occurrencesBetween } from "@/domain/recurrence";
import { parseLinkPreview, youtubeId, youtubeStart, isHttpUrl } from "@/domain/linkPreview";
import { buildGraph, orphanIds } from "@/domain/graph";
import { atTime, layoutDay, minutesOfDay, monthGrid, startOfWeek, weekDates } from "@/domain/calendar";
import { occurrences } from "@/modules/calendar/events";
import type { CalendarEvent, Page, Relation } from "@/domain/types";

describe("recurrence", () => {
  it("daily / every n days", () => {
    expect(nextOccurrence({ freq: "daily", interval: 1, from: "due" }, "2026-11-26", "2026-11-26")).toBe("2026-11-27");
    expect(nextOccurrence({ freq: "daily", interval: 3, from: "due" }, "2026-11-26", "2026-11-27")).toBe("2026-11-29");
  });
  it("weekdays skip the weekend", () => {
    const r = { freq: "weekly" as const, interval: 1, byWeekday: [1, 2, 3, 4, 5], from: "due" as const };
    expect(nextOccurrence(r, "2026-11-27", "2026-11-27")).toBe("2026-11-30"); // Fri → Mon
  });
  it("every 2 weeks keeps the cadence", () => {
    const r = { freq: "weekly" as const, interval: 2, byWeekday: [4], from: "due" as const };
    expect(nextOccurrence(r, "2026-11-26", "2026-11-26")).toBe("2026-12-10");
  });
  it("monthly clamps to the last day of short months", () => {
    const r = { freq: "monthly" as const, interval: 1, from: "due" as const };
    expect(nextOccurrence(r, "2026-01-31", "2026-01-31")).toBe("2026-02-28");
    expect(nextOccurrence(r, "2026-01-31", "2026-02-28")).toBe("2026-03-31");
  });
  it("yearly handles leap days", () => {
    expect(nextOccurrence({ freq: "yearly", interval: 1, from: "due" }, "2028-02-29", "2028-02-29")).toBe("2029-02-28");
  });
  it("lists occurrences in a range across DST changes by calendar date", () => {
    const dates = occurrencesBetween({ freq: "daily", interval: 1, from: "due" }, "2026-03-27", "2026-03-28", "2026-04-01");
    expect(dates).toEqual(["2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31", "2026-04-01"]);
  });
  it("describes rules", () => {
    expect(describeRecurrence({ freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5], from: "due" })).toBe("Every weekday");
    expect(describeRecurrence({ freq: "monthly", interval: 3, from: "completion" })).toBe("Every 3 months after completion");
  });
});

describe("link previews", () => {
  const html = `<html><head><title>Fallback &amp; title</title>
    <meta property="og:title" content="Real &quot;Title&quot;">
    <meta name="description" content="A description">
    <meta property="og:image" content="/img/cover.png">
    <meta property="og:site_name" content="Example">
    <link rel="icon" href="/favicon-32.png"></head></html>`;
  it("prefers Open Graph, resolves relative URLs and decodes entities", () => {
    const p = parseLinkPreview(html, "https://example.com/a/b");
    expect(p.title).toBe('Real "Title"');
    expect(p.description).toBe("A description");
    expect(p.siteName).toBe("Example");
    expect(p.image).toBe("https://example.com/img/cover.png");
    expect(p.favicon).toBe("https://example.com/favicon-32.png");
  });
  it("falls back to <title> and host", () => {
    expect(parseLinkPreview("<title>Only</title>", "https://x.dev").title).toBe("Only");
    expect(parseLinkPreview("", "https://www.x.dev/p").title).toBe("x.dev");
  });
  it("rejects non-http image URLs", () => {
    expect(parseLinkPreview('<meta property="og:image" content="javascript:alert(1)">', "https://a.com").image).toBeNull();
  });
  it("recognises YouTube URLs", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://vimeo.com/123")).toBeNull();
    expect(youtubeStart("https://youtu.be/x?t=1m30s")).toBe(90);
    expect(isHttpUrl("https://a.b/c")).toBe(true);
    expect(isHttpUrl("see https://a.b")).toBe(false);
  });
});

describe("graph", () => {
  const page = (id: string, extra: Partial<Page> = {}): Page => ({
    id, workspaceId: "w", title: id, doc: null, content: "", parentId: null, pinned: false, sortKey: 0, createdAt: 0, updatedAt: 0, deletedAt: null, ...extra,
  });
  const link = (a: string, b: string): Relation => ({
    id: a + b, workspaceId: "w", kind: "link", fromType: "page", fromId: a, toType: "page", toId: b, createdAt: 0, updatedAt: 0, deletedAt: null,
  });
  const pages = [page("a"), page("b"), page("c"), page("d"), page("t", { isTemplate: true })];
  const rels = [link("a", "b"), link("b", "a"), link("b", "c"), link("a", "t")];
  it("dedupes undirected links and ignores templates", () => {
    const g = buildGraph(pages, rels);
    expect(g.links).toHaveLength(2);
    expect(g.nodes.find((n) => n.id === "b")!.degree).toBe(2);
    expect(g.nodes.some((n) => n.id === "t")).toBe(false);
  });
  it("builds local neighbourhoods", () => {
    expect(buildGraph(pages, rels, { focus: "a", depth: 1 }).nodes.map((n) => n.id).sort()).toEqual(["a", "b"]);
    expect(buildGraph(pages, rels, { focus: "a", depth: 2 }).nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
  });
  it("finds orphans", () => {
    expect([...orphanIds(pages, rels)]).toEqual(["d"]);
  });
});

describe("calendar helpers", () => {
  it("uses Monday-first weeks and 6-week month grids", () => {
    expect(startOfWeek("2026-11-26")).toBe("2026-11-23");
    expect(weekDates("2026-11-29")[0]).toBe("2026-11-23");
    const g = monthGrid("2026-11-15");
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-10-26");
  });
  it("packs overlapping events into columns", () => {
    const out = layoutDay([{ start: 0, end: 60 }, { start: 30, end: 90 }, { start: 100, end: 120 }]);
    expect(out.map((o) => [o.col, o.cols])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
  it("keeps recurring events at the same wall-clock time across DST", () => {
    const ev: CalendarEvent = {
      id: "e", workspaceId: "w", title: "Standup", notes: "", allDay: false, start: atTime("2026-03-27", 9 * 60), end: atTime("2026-03-27", 9 * 60 + 15),
      date: null, endDate: null, tz: "UTC", recurrence: { freq: "daily", interval: 1, from: "due" }, taskId: null, color: null, createdAt: 0, updatedAt: 0, deletedAt: null,
    };
    const occ = occurrences([ev], "2026-03-27", "2026-04-02");
    expect(occ).toHaveLength(7);
    for (const o of occ) {
      expect(minutesOfDay(o.start)).toBe(9 * 60);
      expect(o.end - o.start).toBe(15 * 60_000);
    }
  });
  it("expands multi-day all-day events", () => {
    const ev: CalendarEvent = {
      id: "t", workspaceId: "w", title: "Trip", notes: "", allDay: true, start: atTime("2026-11-20", 0), end: atTime("2026-11-23", 0),
      date: "2026-11-20", endDate: "2026-11-22", tz: "UTC", recurrence: null, taskId: null, color: null, createdAt: 0, updatedAt: 0, deletedAt: null,
    };
    expect(occurrences([ev], "2026-11-22", "2026-11-30")).toHaveLength(1);
    expect(occurrences([ev], "2026-11-23", "2026-11-30")).toHaveLength(0);
  });
});
