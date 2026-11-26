import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAdapter } from "@/data/memory";
import {
  initData, createPage, savePageDoc, backlinksOf, unlinkedMentionsOf, deletePageTree, restoreFromTrash, purge, useData,
  findOrCreateTag, addTag, tagsOf, taggedWith, removeTag, createBackup, restoreBackup, exportWorkspaceJson, importBackupJson,
  flushWrites, listActivity, switchWorkspace, createTask,
} from "@/data/store";
import type { DocNode } from "@/domain/types";

const linkDoc = (...ids: string[]): DocNode => ({
  type: "doc",
  content: [{ type: "paragraph", content: ids.map((id) => ({ type: "wikiLink", attrs: { pageId: id, label: id } })) }],
});

let adapter: MemoryAdapter;
beforeEach(async () => {
  adapter = new MemoryAdapter();
  await initData(adapter);
});
const pages = () => useData.getState().tables.pages;

describe("links and backlinks", () => {
  it("diffs link relations as the document changes", () => {
    const a = createPage({ title: "A" });
    const b = createPage({ title: "B" });
    const c = createPage({ title: "C" });
    savePageDoc(a.id, linkDoc(b.id, c.id));
    expect(backlinksOf(b.id).map((p) => p.id)).toEqual([a.id]);
    savePageDoc(a.id, linkDoc(c.id));
    expect(backlinksOf(b.id)).toEqual([]);
    expect(backlinksOf(c.id).map((p) => p.id)).toEqual([a.id]);
    expect(pages().get(a.id)!.content).toBe(c.id);
  });
  it("ignores self links and finds unlinked mentions", () => {
    const a = createPage({ title: "Alpha project" });
    savePageDoc(a.id, linkDoc(a.id));
    expect(backlinksOf(a.id)).toEqual([]);
    const b = createPage({ title: "B" });
    savePageDoc(b.id, { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "the alpha project is late" }] }] });
    expect(unlinkedMentionsOf(a.id, "Alpha project").map((p) => p.id)).toEqual([b.id]);
  });
});

describe("trash", () => {
  it("deletes and restores a page with its subpages", () => {
    const parent = createPage({ title: "Parent" });
    const child = createPage({ title: "Child", parentId: parent.id });
    expect(deletePageTree(parent.id)).toBe(2);
    expect(pages().get(child.id)!.deletedAt).not.toBeNull();
    restoreFromTrash("pages", parent.id);
    expect(pages().get(child.id)!.deletedAt).toBeNull();
  });
  it("restores a child to top level when its parent is still in the trash", () => {
    const parent = createPage({ title: "P" });
    const child = createPage({ title: "C", parentId: parent.id });
    deletePageTree(child.id);
    deletePageTree(parent.id);
    restoreFromTrash("pages", child.id);
    expect(pages().get(child.id)!.parentId).toBeNull();
  });
  it("purges records and the relations that touch them", async () => {
    const a = createPage({ title: "A" });
    const b = createPage({ title: "B" });
    savePageDoc(a.id, linkDoc(b.id));
    deletePageTree(b.id);
    purge([{ table: "pages", id: b.id }]);
    expect(pages().has(b.id)).toBe(false);
    expect([...useData.getState().tables.relations.values()].some((r) => r.toId === b.id)).toBe(false);
    await flushWrites();
    expect((await adapter.list("pages", a.workspaceId)).some((p) => p.id === b.id)).toBe(false);
  });
});

describe("tags", () => {
  it("creates tags case-insensitively and links pages", () => {
    const p = createPage({ title: "P" });
    const t = findOrCreateTag("#Research");
    expect(findOrCreateTag("research").id).toBe(t.id);
    addTag(p.id, t);
    addTag(p.id, t);
    expect(tagsOf(p.id).map((x) => x.name)).toEqual(["Research"]);
    expect(taggedWith(t.id).map((x) => x.id)).toEqual([p.id]);
    removeTag(p.id, t.id);
    expect(tagsOf(p.id)).toEqual([]);
  });
});

describe("backups and import", () => {
  it("restores a backup as a new workspace with remapped ids and intact links", async () => {
    const a = createPage({ title: "A" });
    const b = createPage({ title: "B", parentId: a.id });
    savePageDoc(a.id, linkDoc(b.id));
    addTag(a.id, findOrCreateTag("x"));
    const meta = await createBackup("manual");
    expect(meta.records).toBeGreaterThan(4);
    const [ws] = await restoreBackup(meta.id);
    await switchWorkspace(ws!.id);
    const restored = [...pages().values()];
    const ra = restored.find((p) => p.title === "A")!;
    const rb = restored.find((p) => p.title === "B")!;
    expect(ra.id).not.toBe(a.id);
    expect(rb.parentId).toBe(ra.id);
    expect(backlinksOf(rb.id).map((p) => p.id)).toEqual([ra.id]);
    expect(tagsOf(ra.id).map((t) => t.name)).toEqual(["x"]);
    expect(useData.getState().workspaces.length).toBe(2);
  });
  it("round-trips an export through import", async () => {
    createTask({ title: "Exported task" });
    const json = await exportWorkspaceJson();
    const [ws] = await importBackupJson(json, "imported");
    await switchWorkspace(ws!.id);
    expect([...useData.getState().tables.tasks.values()].some((t) => t.title === "Exported task")).toBe(true);
  });
  it("rejects files that aren't Base backups", async () => {
    await expect(importBackupJson('{"hello":1}')).rejects.toThrow(/Not a Base backup/);
  });
});

describe("activity", () => {
  it("records creation and edits", async () => {
    const t = createTask({ title: "Logged" });
    await flushWrites();
    const rows = await listActivity(t.id);
    expect(rows.map((r) => r.label)).toContain("Created");
  });
});
