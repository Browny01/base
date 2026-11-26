import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { IndexedDbAdapter } from "@/data/idb";
import type { Task } from "@/domain/types";

const task = (id: string, workspaceId: string): Task => ({
  id, workspaceId, title: id, notes: "", status: "todo", priority: 0, dueDate: null, startDate: null, someday: false,
  parentId: null, completedAt: null, sortKey: 0, createdAt: 0, updatedAt: 0, deletedAt: null,
});

describe("IndexedDB adapter", () => {
  it("migrates, writes transactionally and queries by workspace index", async () => {
    const a = new IndexedDbAdapter("test", new IDBFactory());
    await a.open();
    await a.putWorkspace({ id: "w1", name: "One", color: "#000", sortKey: 1, createdAt: 0, updatedAt: 0, archivedAt: null });
    await a.putMany("tasks", [task("a", "w1"), task("b", "w1"), task("c", "w2")]);
    expect((await a.list("tasks", "w1")).map((t) => t.id).sort()).toEqual(["a", "b"]);
    expect(await a.count("tasks", "w2")).toBe(1);
    await a.deleteMany("tasks", ["a"]);
    expect(await a.count("tasks", "w1")).toBe(1);
    expect(await a.listWorkspaces()).toHaveLength(1);
  });

  it("handles 50k records", async () => {
    const a = new IndexedDbAdapter("big", new IDBFactory());
    await a.open();
    const rows = Array.from({ length: 50_000 }, (_, i) => task(`t${i}`, "w"));
    await a.putMany("tasks", rows);
    expect(await a.count("tasks", "w")).toBe(50_000);
  });
});
