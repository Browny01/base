import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAdapter } from "@/data/memory";
import {
  applySyncWorkspace, createTask, createWorkspace, initData, patchRecord, readSyncWorkspace, switchWorkspace,
} from "@/data/store";
import { attachmentIds, mergeWorkspace } from "@/data/syncMerge";

let workspaceId: string;

beforeEach(async () => {
  await initData(new MemoryAdapter(), { seed: false });
  workspaceId = (await createWorkspace("Sync test")).id;
  await switchWorkspace(workspaceId, { fresh: true });
});

describe("workspace merge", () => {
  it("merges offline edits to different records and carries a permanent deletion", async () => {
    const a = createTask({ title: "A" });
    const b = createTask({ title: "B" });
    const c = createTask({ title: "C" });
    const { data: base } = await readSyncWorkspace(workspaceId);
    const local = { ...base, tasks: [{ ...a, title: "Local A" }, b, c] };
    const cloud = { ...base, tasks: [a, { ...b, title: "Cloud B" }] };
    const { merged, conflicts } = mergeWorkspace(local, cloud, base);
    expect(conflicts).toBe(0);
    expect(merged.tasks?.map((task) => task.title).sort()).toEqual(["Cloud B", "Local A"]);
  });

  it("only applies the conflict preference to conflicting records", async () => {
    const task = createTask({ title: "Before" });
    const other = createTask({ title: "Independent" });
    const { data: base } = await readSyncWorkspace(workspaceId);
    const local = { ...base, tasks: [{ ...task, title: "Local" }, { ...other, title: "Independent edit" }] };
    const cloud = { ...base, tasks: [{ ...task, title: "Cloud" }, other] };
    const result = mergeWorkspace(local, cloud, base, "cloud");
    expect(result.conflicts).toBe(1);
    expect(result.merged.tasks?.map((row) => row.title).sort()).toEqual(["Cloud", "Independent edit"]);
  });

  it("preserves an edit made after the sync read and permits a fresh retry", async () => {
    const task = createTask({ title: "Before" });
    const previous = await readSyncWorkspace(workspaceId);
    const incoming = { ...previous.data, tasks: [{ ...task, title: "Cloud" }] };
    patchRecord("tasks", task.id, { title: "Made during download" });
    await expect(applySyncWorkspace(incoming, previous)).rejects.toThrow("changed during sync");
    const next = await readSyncWorkspace(workspaceId);
    expect(next.data.tasks?.[0]?.title).toBe("Made during download");
    await applySyncWorkspace(incoming, next);
    expect((await readSyncWorkspace(workspaceId)).data.tasks?.[0]?.title).toBe("Cloud");
  });

  it("finds content addressed files in database records", async () => {
    const { data } = await readSyncWorkspace(workspaceId);
    const id = "a".repeat(64);
    const files = [{ id, name: "example.txt", type: "text/plain", size: 1 }];
    const row = { workspaceId, id: "a", collectionId: "b", createdAt: 0, updatedAt: 0, deletedAt: null, pageId: null, sortKey: 0, values: { files } };
    expect(attachmentIds({ ...data, dbRecords: [row, row] })).toEqual(new Set([id]));
  });
});
