import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAdapter } from "@/data/memory";
import {
  initData, createTask, toggleTaskDone, useData, undo, createPage, savePageDoc, listPageVersions, restorePageVersion, flushWrites,
  getOrCreateDailyNote, dailyNoteFor, setAliases, unlinkedMentionsOf, createProject, createMilestone, projectProgress, startTimer,
  stopTimer, runningEntry, trackedMs, createSyncedBlock, saveSyncedBlock, syncedBlockUsage, switchWorkspace, whenHydrated,
  exportWorkspaceJson, importBackupJson, createEvent, setHomeLayout, subtaskStats, patchRecord,
} from "@/data/store";
import { today, addDays } from "@/domain/dates";
import type { DocNode } from "@/domain/types";

let adapter: MemoryAdapter;
beforeEach(async () => {
  adapter = new MemoryAdapter();
  await initData(adapter);
});
const tasks = () => [...useData.getState().tables.tasks.values()];
const para = (text: string): DocNode => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("recurring tasks", () => {
  it("completing creates the next instance in one undo step", () => {
    const t = createTask({ title: "Water plants", dueDate: "2026-11-26", recurrence: { freq: "weekly", interval: 1, byWeekday: [4], from: "due" } });
    toggleTaskDone(t.id);
    const open = tasks().filter((x) => x.title === "Water plants" && x.status === "todo");
    expect(open).toHaveLength(1);
    expect(open[0]!.dueDate).toBe("2026-12-03");
    expect(open[0]!.recurrence).not.toBeNull();
    expect(useData.getState().tables.tasks.get(t.id)!.recurrence).toBeNull();
    undo();
    expect(tasks().filter((x) => x.title === "Water plants")).toHaveLength(1);
    expect(useData.getState().tables.tasks.get(t.id)!.status).toBe("todo");
  });
  it("counts from completion when asked", () => {
    const t = createTask({ title: "Haircut", dueDate: "2020-01-01", recurrence: { freq: "daily", interval: 30, from: "completion" } });
    toggleTaskDone(t.id);
    expect(tasks().find((x) => x.title === "Haircut" && x.status === "todo")!.dueDate).toBe(addDays(today(), 30));
  });
});

describe("page versions", () => {
  it("snapshots the previous state and restores it", async () => {
    const p = createPage({ title: "Doc" });
    savePageDoc(p.id, para("first"));
    savePageDoc(p.id, para("second")); // snapshots "first" (an empty page has nothing to keep)
    await flushWrites();
    const versions = await listPageVersions(p.id);
    expect(versions).toHaveLength(1);
    restorePageVersion(versions[0]!);
    expect(useData.getState().tables.pages.get(p.id)!.content).toBe("first");
  });
});

describe("daily notes and aliases", () => {
  it("creates one note per date", () => {
    const a = getOrCreateDailyNote("2026-11-26");
    expect(getOrCreateDailyNote("2026-11-26").id).toBe(a.id);
    expect(dailyNoteFor("2026-11-26")!.content).toContain("Focus");
  });
  it("unlinked mentions match aliases", () => {
    const target = createPage({ title: "Systemly" });
    setAliases(target.id, ["SYS", " sys ", "Systemly Inc"]);
    expect(useData.getState().tables.pages.get(target.id)!.aliases).toEqual(["SYS", "sys", "Systemly Inc"]);
    const other = createPage({ title: "Notes" });
    savePageDoc(other.id, para("Met the Systemly Inc team"));
    expect(unlinkedMentionsOf(target.id, "Nonexistent title").map((p) => p.id)).toEqual([other.id]);
  });
});

describe("projects", () => {
  it("creates a brief page and rolls up progress, ignoring cancelled tasks", () => {
    const pr = createProject({ name: "Launch" });
    expect(useData.getState().tables.pages.get(pr.briefPageId!)!.projectId).toBe(pr.id);
    const m = createMilestone(pr.id, "Beta");
    const a = createTask({ title: "a", projectId: pr.id, milestoneId: m.id });
    createTask({ title: "b", projectId: pr.id });
    const c = createTask({ title: "c", projectId: pr.id });
    toggleTaskDone(a.id);
    patchRecord("tasks", c.id, { status: "cancelled" });
    expect(projectProgress(pr.id)).toEqual({ total: 2, done: 1, ratio: 0.5 });
    expect(projectProgress(pr.id, m.id).ratio).toBe(1);
  });
  it("indexes subtasks", () => {
    const parent = createTask({ title: "p" });
    const s1 = createTask({ title: "s1", parentId: parent.id });
    createTask({ title: "s2", parentId: parent.id });
    toggleTaskDone(s1.id);
    expect(subtaskStats().get(parent.id)).toEqual({ total: 2, done: 1 });
  });
});

describe("time tracking", () => {
  it("runs one timer at a time and totals entries", () => {
    const t = createTask({ title: "Deep work" });
    startTimer({ taskId: t.id });
    const first = runningEntry()!;
    startTimer({ note: "Other" });
    expect(useData.getState().tables.timeEntries.get(first.id)!.end).not.toBeNull();
    stopTimer();
    expect(runningEntry()).toBeUndefined();
    expect(trackedMs((e) => e.taskId === t.id)).toBeGreaterThanOrEqual(0);
  });
});

describe("synced blocks", () => {
  it("stores content once and reports where it is used", () => {
    const b = createSyncedBlock(para("shared"));
    const p1 = createPage({ title: "1" });
    savePageDoc(p1.id, { type: "doc", content: [{ type: "syncedBlock", attrs: { blockId: b.id } }] });
    saveSyncedBlock(b.id, para("edited"));
    expect(useData.getState().tables.syncedBlocks.get(b.id)!.content).toBe("edited");
    expect(syncedBlockUsage(b.id).map((p) => p.id)).toEqual([p1.id]);
  });
});

describe("startup cache", () => {
  it("shows the cached snapshot, then reconciles with tables while keeping new edits", async () => {
    const ws = useData.getState().activeWorkspaceId!;
    const stale = createTask({ title: "Stale title" });
    await flushWrites();
    // Snapshot that disagrees with the tables.
    await adapter.writeWorkspaceCache(ws, JSON.stringify({ v: 1, ws, tables: { tasks: [{ ...stale, title: "Cached title" }] } }));
    await switchWorkspace(ws);
    expect(useData.getState().tables.tasks.get(stale.id)!.title).toBe("Cached title");
    const fresh = createTask({ title: "Made during reconcile" });
    await whenHydrated();
    expect(useData.getState().tables.tasks.get(stale.id)!.title).toBe("Stale title");
    expect(useData.getState().tables.tasks.has(fresh.id)).toBe(true);
    expect(useData.getState().tables.pages.size).toBeGreaterThan(0); // tables missing from the cache come back
  });
});

describe("backup of Phase 3 data", () => {
  it("round-trips projects, milestones, events and home layout with remapped references", async () => {
    const pr = createProject({ name: "P" });
    const m = createMilestone(pr.id, "M");
    const t = createTask({ title: "T", projectId: pr.id, milestoneId: m.id });
    createEvent({ title: "Block", start: Date.now(), end: Date.now() + 1800_000, taskId: t.id });
    await setHomeLayout("business", [{ id: "projects", type: "projects", span: 2 }]);
    const [ws] = await importBackupJson(await exportWorkspaceJson(), "imported");
    await switchWorkspace(ws!.id);
    const s = useData.getState();
    const rp = [...s.tables.projects.values()][0]!;
    const rt = [...s.tables.tasks.values()].find((x) => x.title === "T")!;
    const re = [...s.tables.events.values()][0]!;
    expect(rp.id).not.toBe(pr.id);
    expect(rt.projectId).toBe(rp.id);
    expect(s.tables.milestones.get(rt.milestoneId!)!.projectId).toBe(rp.id);
    expect(re.taskId).toBe(rt.id);
    expect(s.tables.pages.get(rp.briefPageId!)).toBeDefined();
    expect(s.workspaces.find((w) => w.id === ws!.id)!.home?.preset).toBe("business");
  });
});
