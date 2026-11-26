import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAdapter } from "@/data/memory";
import {
  initData, createTask, toggleTaskDone, undo, redo, useData, flushWrites, softDelete, createCapture, processCapture,
  createWorkspace, switchWorkspace,
} from "@/data/store";

let adapter: MemoryAdapter;
beforeEach(async () => {
  adapter = new MemoryAdapter();
  await initData(adapter);
});

const tasks = () => [...useData.getState().tables.tasks.values()];

describe("data store", () => {
  it("seeds a first-run workspace", async () => {
    const s = useData.getState();
    expect(s.status).toBe("ready");
    expect(s.workspaces).toHaveLength(1);
    expect(tasks().length).toBeGreaterThan(0);
  });

  it("persists commits through the adapter", async () => {
    const t = createTask({ title: "Write spec" });
    await flushWrites();
    const stored = await adapter.list("tasks", t.workspaceId);
    expect(stored.find((x) => x.id === t.id)?.title).toBe("Write spec");
  });

  it("undoes and redoes completion, in memory and in storage", async () => {
    const t = createTask({ title: "Ship" });
    toggleTaskDone(t.id);
    expect(useData.getState().tables.tasks.get(t.id)!.status).toBe("done");
    expect(undo()).toBe("Complete task");
    expect(useData.getState().tables.tasks.get(t.id)!.status).toBe("todo");
    await flushWrites();
    expect((await adapter.list("tasks", t.workspaceId)).find((x) => x.id === t.id)!.status).toBe("todo");
    redo();
    expect(useData.getState().tables.tasks.get(t.id)!.completedAt).not.toBeNull();
  });

  it("undoing a creation removes the record", async () => {
    const t = createTask({ title: "Temp" });
    undo();
    expect(useData.getState().tables.tasks.has(t.id)).toBe(false);
    await flushWrites();
    expect((await adapter.list("tasks", t.workspaceId)).some((x) => x.id === t.id)).toBe(false);
  });

  it("soft-deletes and restores via undo", () => {
    const t = createTask({ title: "Delete me" });
    softDelete("tasks", [t.id]);
    expect(useData.getState().tables.tasks.get(t.id)!.deletedAt).not.toBeNull();
    undo();
    expect(useData.getState().tables.tasks.get(t.id)!.deletedAt).toBeNull();
  });

  it("converts a capture to a task in one undoable step", () => {
    const c = createCapture("Call the accountant\nabout Q3", "task");
    const id = processCapture(c.id, "task")!;
    const task = useData.getState().tables.tasks.get(id)!;
    expect(task.title).toBe("Call the accountant");
    expect(task.notes).toBe("about Q3");
    expect(useData.getState().tables.captures.get(c.id)!.processedAt).not.toBeNull();
    undo();
    expect(useData.getState().tables.tasks.has(id)).toBe(false);
    expect(useData.getState().tables.captures.get(c.id)!.processedAt).toBeNull();
  });

  it("keeps workspaces isolated", async () => {
    const first = useData.getState().activeWorkspaceId!;
    createTask({ title: "Personal only" });
    await flushWrites();
    const ws = await createWorkspace("Studio");
    await switchWorkspace(ws.id);
    expect(tasks().some((t) => t.title === "Personal only")).toBe(false);
    await switchWorkspace(first);
    expect(tasks().some((t) => t.title === "Personal only")).toBe(true);
  });
});
