import { describe, expect, it } from "vitest";
import { fuzzyFilter, fuzzyMatch } from "@/domain/fuzzy";
import { addDays, formatDueDate, nextWeek, toLocalDate } from "@/domain/dates";
import { newId } from "@/domain/ids";

describe("fuzzy", () => {
  it("prefers prefix and word-start matches", () => {
    const r = fuzzyFilter(["Settings", "Open settings", "Toggle sidebar", "Reset tags"], "set", (x) => x);
    expect(r[0]!.item).toBe("Settings");
    expect(r.map((x) => x.item)).toContain("Reset tags");
  });
  it("matches subsequences and rejects missing characters", () => {
    expect(fuzzyMatch("tgsb", "Toggle sidebar")).not.toBeNull();
    expect(fuzzyMatch("xyz", "Toggle sidebar")).toBeNull();
  });
  it("returns highlight indices", () => {
    expect(fuzzyMatch("bar", "Sidebar")!.indices).toEqual([4, 5, 6]);
  });
});

describe("dates", () => {
  it("adds days across month and DST boundaries by calendar date", () => {
    expect(addDays("2026-03-31", 1)).toBe("2026-04-01");
    expect(addDays("2026-10-03", 2)).toBe("2026-10-05"); // AU DST start weekend
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09"); // US DST start weekend
  });
  it("formats relative due dates", () => {
    expect(formatDueDate("2026-11-26", "2026-11-26")).toBe("Today");
    expect(formatDueDate("2026-11-27", "2026-11-26")).toBe("Tomorrow");
    expect(formatDueDate("2026-11-25", "2026-11-26")).toBe("Yesterday");
  });
  it("finds next Monday", () => {
    expect(nextWeek("2026-11-26")).toBe("2026-11-30"); // Thu → Mon
    expect(nextWeek("2026-11-30")).toBe("2026-12-07"); // Mon → next Mon
  });
  it("formats local dates without zone shifts", () => {
    expect(toLocalDate(new Date(2026, 0, 1, 23, 30))).toBe("2026-01-01");
  });
});

describe("ids", () => {
  it("are unique and time-sortable", () => {
    const a = newId(1_000);
    const b = newId(2_000);
    expect(a < b).toBe(true);
    expect(new Set(Array.from({ length: 1000 }, () => newId())).size).toBe(1000);
  });
});

describe("externalHttpUrl", () => {
  it("only lets http(s) addresses through", async () => {
    const { externalHttpUrl } = await import("@/domain/linkPreview");
    expect(externalHttpUrl(" https://example.com/a?b=1 ")).toBe("https://example.com/a?b=1");
    expect(externalHttpUrl("http://localhost:3000")).toBe("http://localhost:3000/");
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "file:///etc/passwd", "blob:https://x/y", "mailto:a@b.c", "//evil.com", "example.com", ""]) {
      expect(externalHttpUrl(bad), bad).toBeNull();
    }
  });
});
