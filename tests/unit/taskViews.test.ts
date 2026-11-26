import { describe, expect, it } from "vitest";
import { buildRows } from "@/modules/tasks/Tasks";
import type { Task } from "@/domain/types";

const NOW = "2026-11-26";
let n = 0;
const t = (p: Partial<Task>): Task => ({
  id: `t${++n}`, workspaceId: "w", title: "x", notes: "", status: "todo", priority: 0, dueDate: null, startDate: null,
  someday: false, parentId: null, completedAt: null, sortKey: n, createdAt: 0, updatedAt: 0, deletedAt: null, ...p,
});
const ids = (rows: ReturnType<typeof buildRows>) => rows.filter((r) => r.type === "task").map((r) => (r as { id: string }).id);

describe("task views", () => {
  const overdue = t({ dueDate: "2026-11-20" });
  const due = t({ dueDate: NOW, priority: 1 });
  const later = t({ dueDate: "2026-12-01" });
  const someday = t({ someday: true });
  const done = t({ status: "done", completedAt: 5, dueDate: NOW });
  const deleted = t({ dueDate: NOW, deletedAt: 1 });
  const all = [overdue, due, later, someday, done, deleted];

  it("Today groups overdue first and hides done/deleted", () => {
    const rows = buildRows("today", all, new Set(), NOW);
    expect(rows[0]).toMatchObject({ type: "header", label: "Overdue" });
    expect(ids(rows)).toEqual([overdue.id, due.id]);
  });
  it("keeps tasks completed this session visible", () => {
    expect(ids(buildRows("today", all, new Set([done.id]), NOW))).toContain(done.id);
  });
  it("Upcoming only shows future dates", () => {
    expect(ids(buildRows("upcoming", all, new Set(), NOW))).toEqual([later.id]);
  });
  it("Anytime excludes someday; Someday only someday", () => {
    expect(ids(buildRows("anytime", all, new Set(), NOW))).not.toContain(someday.id);
    expect(ids(buildRows("someday", all, new Set(), NOW))).toEqual([someday.id]);
  });
  it("Logbook shows completed", () => {
    expect(ids(buildRows("logbook", all, new Set(), NOW))).toEqual([done.id]);
  });
  it("sorts urgent before none", () => {
    expect(ids(buildRows("anytime", [t({ priority: 0 }), t({ priority: 1, title: "u" })], new Set(), NOW))[0]).toBe(`t${n}`);
  });
});
