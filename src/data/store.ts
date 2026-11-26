import { create } from "zustand";
import type { Activity, BackupMeta, Capture, CaptureKind, DocNode, EntityType, Id, Page, Relation, Tag, Task, TableMap, TableName, Workspace } from "@/domain/types";
import { TABLES } from "@/domain/types";
import { newId } from "@/domain/ids";
import { today } from "@/domain/dates";
import { docLinks, docToText, remapDocLinks, textToDoc } from "@/domain/doc";
import type { StorageAdapter } from "./adapter";
import { toast } from "@/state/toasts";

/**
 * Client data store.
 *
 * Records for the active workspace live in Maps that are mutated in place; a
 * per-table version counter is bumped on every commit. Row components select a
 * single record by id (only that row re-renders when it changes); list views
 * select the version and derive their rows with useMemo.
 *
 * All writes go through `commit`, which applies changes optimistically, pushes
 * an undo entry and persists through the adapter in order.
 */

type AnyRecord = TableMap[TableName];
type Tables = { [K in TableName]: Map<Id, TableMap[K]> };

export interface Change {
  table: TableName;
  before: AnyRecord | null;
  after: AnyRecord | null;
}
interface Batch {
  label: string;
  changes: Change[];
}

interface DataState {
  status: "loading" | "ready" | "error";
  error: string | null;
  adapterKind: StorageAdapter["kind"] | null;
  workspaces: Workspace[];
  activeWorkspaceId: Id | null;
  tables: Tables;
  versions: Record<TableName, number>;
  canUndo: boolean;
  canRedo: boolean;
}

const emptyTables = (): Tables => ({ tasks: new Map(), pages: new Map(), captures: new Map(), relations: new Map(), tags: new Map() });
const zeroVersions = (): Record<TableName, number> => ({ tasks: 0, pages: 0, captures: 0, relations: 0, tags: 0 });

export const useData = create<DataState>(() => ({
  status: "loading",
  error: null,
  adapterKind: null,
  workspaces: [],
  activeWorkspaceId: null,
  tables: emptyTables(),
  versions: zeroVersions(),
  canUndo: false,
  canRedo: false,
}));

let adapter: StorageAdapter | null = null;
let writeChain: Promise<void> = Promise.resolve();
const undoStack: Batch[] = [];
const redoStack: Batch[] = [];
const UNDO_LIMIT = 200;
const LAST_WS_KEY = "base.lastWorkspace";

const get = useData.getState;
const set = useData.setState;

function safeLocal(fn: () => void) {
  try {
    fn();
  } catch {
    /* storage unavailable (private mode) — non-critical */
  }
}

// ---------------------------------------------------------------------------
// Lifecycle

export async function initData(a: StorageAdapter, opts: { seed?: boolean } = {}) {
  adapter = a;
  try {
    await a.open();
    let workspaces = (await a.listWorkspaces()).filter((w) => !w.archivedAt);
    if (!workspaces.length && opts.seed !== false) {
      workspaces = [await seedFirstRun(a)];
    }
    workspaces.sort((x, y) => x.sortKey - y.sortKey);
    set({ workspaces, adapterKind: a.kind });
    let last: string | null = null;
    safeLocal(() => (last = localStorage.getItem(LAST_WS_KEY)));
    const initial = workspaces.find((w) => w.id === last) ?? workspaces[0];
    if (initial) await switchWorkspace(initial.id);
    set({ status: "ready" });
  } catch (err) {
    console.error(err);
    set({ status: "error", error: err instanceof Error ? err.message : String(err) });
  }
}

export async function switchWorkspace(id: Id) {
  if (!adapter) throw new Error("Data not initialised");
  const started = performance.now();
  const a = adapter;
  const loaded = await Promise.all(TABLES.map((t) => a.list(t, id)));
  const tables = emptyTables();
  TABLES.forEach((t, i) => {
    const map = tables[t] as Map<Id, AnyRecord>;
    for (const r of loaded[i]!) map.set(r.id, r);
  });
  undoStack.length = 0;
  redoStack.length = 0;
  const v = get().versions;
  const versions = { ...v };
  for (const t of TABLES) versions[t] += 1;
  set({ activeWorkspaceId: id, tables, versions, canUndo: false, canRedo: false });
  for (const l of loadListeners) l(id);
  safeLocal(() => localStorage.setItem(LAST_WS_KEY, id));
  if (import.meta.env.DEV) {
    console.debug(`[base] workspace loaded in ${(performance.now() - started).toFixed(1)}ms`, {
      tasks: tables.tasks.size,
      pages: tables.pages.size,
    });
  }
}

// ---------------------------------------------------------------------------
// Commit / undo

function apply(changes: Change[], direction: "forward" | "backward") {
  const { tables, versions } = get();
  const bumped = { ...versions };
  for (const c of changes) {
    const rec = direction === "forward" ? c.after : c.before;
    const id = (c.after ?? c.before)!.id;
    const map = tables[c.table] as Map<Id, AnyRecord>;
    if (rec) map.set(id, rec);
    else map.delete(id);
    bumped[c.table] += 1;
  }
  set({ versions: bumped });
}

function persist(changes: Change[], direction: "forward" | "backward") {
  const a = adapter;
  if (!a) return;
  const puts = new Map<TableName, AnyRecord[]>();
  const dels = new Map<TableName, Id[]>();
  for (const c of changes) {
    const rec = direction === "forward" ? c.after : c.before;
    if (rec) (puts.get(c.table) ?? puts.set(c.table, []).get(c.table)!).push(rec);
    else (dels.get(c.table) ?? dels.set(c.table, []).get(c.table)!).push((c.after ?? c.before)!.id);
  }
  writeChain = writeChain
    .then(async () => {
      for (const t of TABLES) {
        const p = puts.get(t);
        if (p) await a.putMany(t, p as never);
        const d = dels.get(t);
        if (d) await a.deleteMany(t, d);
      }
    })
    .catch((err) => {
      console.error("[base] write failed", err);
      toast({ title: "Couldn't save changes", description: String(err?.message ?? err), tone: "danger" });
    });
}

// ---------------------------------------------------------------------------
// Listeners (search index, activity) — kept outside React.

const commitListeners = new Set<(changes: Change[]) => void>();
const loadListeners = new Set<(workspaceId: Id) => void>();
export function onCommit(fn: (changes: Change[]) => void) {
  commitListeners.add(fn);
  return () => commitListeners.delete(fn);
}
export function onWorkspaceLoaded(fn: (workspaceId: Id) => void) {
  loadListeners.add(fn);
  return () => loadListeners.delete(fn);
}
function notify(changes: Change[]) {
  for (const l of commitListeners) l(changes);
}

// ---------------------------------------------------------------------------
// Activity history

const ENTITY_OF: Partial<Record<TableName, EntityType>> = { tasks: "task", pages: "page" };
/** Silent edits (typing) are logged at most once per entity per window. */
const SILENT_WINDOW = 10 * 60_000;
const lastSilent = new Map<Id, number>();

function recordActivity(label: string, changes: Change[], undoable: boolean) {
  const a = adapter;
  if (!a) return;
  const now = Date.now();
  const rows: Activity[] = [];
  for (const c of changes) {
    const type = ENTITY_OF[c.table];
    const rec = (c.after ?? c.before)!;
    if (!type) continue;
    if (!undoable) {
      if (now - (lastSilent.get(rec.id) ?? 0) < SILENT_WINDOW) continue;
      lastSilent.set(rec.id, now);
    }
    rows.push({ id: newId(now), workspaceId: rec.workspaceId, entityType: type, entityId: rec.id, label: c.before ? label : `Created`, at: now });
  }
  if (rows.length) writeChain = writeChain.then(() => a.putActivity(rows)).catch((e) => console.error("[base] activity", e));
}

export function listActivity(entityId: Id, limit = 30) {
  return adapter ? adapter.listActivity(entityId, limit) : Promise.resolve([]);
}

export function commit(label: string, changes: Change[], opts: { undoable?: boolean } = {}) {
  if (!changes.length) return;
  apply(changes, "forward");
  persist(changes, "forward");
  notify(changes);
  recordActivity(label, changes, opts.undoable !== false);
  if (opts.undoable !== false) {
    undoStack.push({ label, changes });
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    redoStack.length = 0;
    set({ canUndo: true, canRedo: false });
  }
}

export function undo(): string | null {
  const batch = undoStack.pop();
  if (!batch) return null;
  apply([...batch.changes].reverse(), "backward");
  persist(batch.changes, "backward");
  notify(batch.changes.map((c) => ({ table: c.table, before: c.after, after: c.before })));
  redoStack.push(batch);
  set({ canUndo: undoStack.length > 0, canRedo: true });
  return batch.label;
}

export function redo(): string | null {
  const batch = redoStack.pop();
  if (!batch) return null;
  apply(batch.changes, "forward");
  persist(batch.changes, "forward");
  notify(batch.changes);
  undoStack.push(batch);
  set({ canUndo: true, canRedo: redoStack.length > 0 });
  return batch.label;
}

/** Resolves when all queued writes have reached storage. */
export function flushWrites() {
  return writeChain;
}

// ---------------------------------------------------------------------------
// Generic record helpers

function wsId(): Id {
  const id = get().activeWorkspaceId;
  if (!id) throw new Error("No active workspace");
  return id;
}

export function getRecord<T extends TableName>(table: T, id: Id): TableMap[T] | undefined {
  return get().tables[table].get(id) as TableMap[T] | undefined;
}

export function patchRecord<T extends TableName>(
  table: T,
  id: Id,
  patch: Partial<TableMap[T]>,
  label = "Edit",
  opts?: { undoable?: boolean },
) {
  const before = getRecord(table, id);
  if (!before) return;
  const after = { ...before, ...patch, updatedAt: Date.now() } as TableMap[T];
  commit(label, [{ table, before, after }], opts);
}

export function patchMany<T extends TableName>(table: T, ids: Id[], patch: Partial<TableMap[T]>, label = "Edit") {
  const now = Date.now();
  const changes: Change[] = [];
  for (const id of ids) {
    const before = getRecord(table, id);
    if (before) changes.push({ table, before, after: { ...before, ...patch, updatedAt: now } as TableMap[T] });
  }
  commit(label, changes);
}

export function softDelete(table: TableName, ids: Id[], label = "Delete") {
  patchMany(table, ids, { deletedAt: Date.now() } as never, label);
}

function base(now = Date.now()) {
  return { id: newId(now), workspaceId: wsId(), createdAt: now, updatedAt: now, deletedAt: null };
}

// ---------------------------------------------------------------------------
// Domain actions

export function createTask(input: Partial<Task> & { title: string }): Task {
  const now = Date.now();
  const task: Task = {
    ...base(now),
    notes: "",
    status: "todo",
    priority: 0,
    dueDate: null,
    startDate: null,
    someday: false,
    parentId: null,
    completedAt: null,
    sortKey: -now,
    ...input,
  };
  commit("Create task", [{ table: "tasks", before: null, after: task }]);
  return task;
}

export function toggleTaskDone(id: Id) {
  const t = getRecord("tasks", id);
  if (!t) return;
  const done = t.status === "done";
  patchRecord(
    "tasks",
    id,
    { status: done ? "todo" : "done", completedAt: done ? null : Date.now() },
    done ? "Reopen task" : "Complete task",
  );
}

export function createPage(input: Partial<Page> = {}): Page {
  const now = Date.now();
  const page: Page = {
    ...base(now),
    title: "",
    doc: null,
    content: "",
    parentId: null,
    pinned: false,
    sortKey: now,
    ...input,
  };
  commit("Create page", [{ table: "pages", before: null, after: page }]);
  return page;
}

export function createCapture(text: string, kind: CaptureKind): Capture {
  const now = Date.now();
  const capture: Capture = { ...base(now), text, kind, processedAt: null };
  commit("Capture", [{ table: "captures", before: null, after: capture }]);
  return capture;
}

/** Turns an inbox capture into a task or page in one undoable step. */
export function processCapture(id: Id, into: "task" | "page" | "archive"): Id | null {
  const c = getRecord("captures", id);
  if (!c) return null;
  const now = Date.now();
  const changes: Change[] = [{ table: "captures", before: c, after: { ...c, processedAt: now, updatedAt: now } }];
  let createdId: Id | null = null;
  if (into === "task") {
    const [first, ...rest] = c.text.split("\n");
    const task: Task = {
      ...base(now),
      title: (first ?? "").trim() || "Untitled task",
      notes: rest.join("\n").trim(),
      status: "todo",
      priority: 0,
      dueDate: null,
      startDate: null,
      someday: false,
      parentId: null,
      completedAt: null,
      sortKey: -now,
    };
    changes.push({ table: "tasks", before: null, after: task });
    createdId = task.id;
  } else if (into === "page") {
    const [first, ...rest] = c.text.split("\n");
    const page: Page = {
      ...base(now),
      title: (first ?? "").trim(),
      doc: rest.join("\n").trim() ? textToDoc(rest.join("\n").trim()) : null,
      content: rest.join("\n").trim(),
      parentId: null,
      pinned: false,
      sortKey: now,
    };
    changes.push({ table: "pages", before: null, after: page });
    createdId = page.id;
  }
  commit(into === "archive" ? "Archive capture" : `Convert to ${into}`, changes);
  return createdId;
}

// ---------------------------------------------------------------------------
// Workspaces

const WS_COLORS = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

export async function createWorkspace(name: string): Promise<Workspace> {
  if (!adapter) throw new Error("Data not initialised");
  const now = Date.now();
  const existing = get().workspaces;
  const ws: Workspace = {
    id: newId(now),
    name: name.trim() || "Untitled workspace",
    color: WS_COLORS[existing.length % WS_COLORS.length]!,
    sortKey: (existing.at(-1)?.sortKey ?? 0) + 1,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
  };
  await adapter.putWorkspace(ws);
  set({ workspaces: [...existing, ws] });
  return ws;
}

export async function updateWorkspace(id: Id, patch: Partial<Workspace>) {
  if (!adapter) return;
  const ws = get().workspaces.find((w) => w.id === id);
  if (!ws) return;
  const next = { ...ws, ...patch, updatedAt: Date.now() };
  await adapter.putWorkspace(next);
  set({
    workspaces: get()
      .workspaces.map((w) => (w.id === id ? next : w))
      .filter((w) => !w.archivedAt),
  });
}

async function seedFirstRun(a: StorageAdapter): Promise<Workspace> {
  const now = Date.now();
  const ws: Workspace = {
    id: newId(now),
    name: "Personal",
    color: WS_COLORS[0]!,
    sortKey: 1,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
  };
  await a.putWorkspace(ws);
  const common = { workspaceId: ws.id, createdAt: now, updatedAt: now, deletedAt: null };
  const t = today();
  const task = (title: string, i: number, extra: Partial<Task> = {}): Task => ({
    ...common,
    id: newId(now + i),
    title,
    notes: "",
    status: "todo",
    priority: 0,
    dueDate: null,
    startDate: null,
    someday: false,
    parentId: null,
    completedAt: null,
    sortKey: -(now + i),
    ...extra,
  });
  await a.putMany("tasks", [
    task("Open the command palette with ⌘K / Ctrl K", 3, { dueDate: t, priority: 2 }),
    task("Capture a thought with Q from anywhere", 2, { dueDate: t }),
    task("Create a second workspace for a business", 1, { priority: 3 }),
  ]);
  await a.putMany("pages", [
    {
      ...common,
      id: newId(now + 10),
      title: "Welcome to Base",
      doc: null,
      content:
        "Base keeps your tasks, notes and plans in one local-first workspace.\n\n" +
        "A few things to try:\n" +
        "• ⌘K / Ctrl K opens the command palette — navigate, create and change settings.\n" +
        "• Q captures anything into the Inbox without leaving what you're doing.\n" +
        "• ? lists every keyboard shortcut.\n" +
        "• ⌘\\ / Ctrl \\ collapses the sidebar; ⌘. / Ctrl . toggles the inspector.\n\n" +
        "Everything is stored on this device. Nothing is sent anywhere.",
      // Filled from `content` the first time the page is opened.
      parentId: null,
      pinned: true,
      sortKey: now,
    },
  ]);
  return ws;
}

// ---------------------------------------------------------------------------
// Developer: large-workspace generator for performance testing

export async function generateTestData(taskCount: number, pageCount: number) {
  if (!adapter) return;
  const workspaceId = wsId();
  const words = "plan review draft ship call email research invoice design refactor write outline budget meeting follow-up launch".split(" ");
  const pick = (i: number) => words[i % words.length]!;
  const now = Date.now();
  const t0 = today();
  const CHUNK = 5000;
  for (let start = 0; start < taskCount; start += CHUNK) {
    const batch: Task[] = [];
    for (let i = start; i < Math.min(taskCount, start + CHUNK); i++) {
      const done = i % 5 === 0;
      batch.push({
        id: newId(now - i),
        workspaceId,
        createdAt: now - i * 60_000,
        updatedAt: now - i * 60_000,
        deletedAt: null,
        title: `[test] ${pick(i)} ${pick(i * 7)} ${pick(i * 13)} #${i}`,
        notes: "",
        status: done ? "done" : "todo",
        priority: (i % 5) as Task["priority"],
        dueDate: i % 3 === 0 ? t0 : null,
        startDate: null,
        someday: i % 11 === 0,
        parentId: null,
        completedAt: done ? now - i * 60_000 : null,
        sortKey: -(now - i),
      });
    }
    await adapter.putMany("tasks", batch);
  }
  const pages: Page[] = [];
  for (let i = 0; i < pageCount; i++) {
    pages.push({
      id: newId(now - i - 1_000_000),
      workspaceId,
      createdAt: now - i * 3_600_000,
      updatedAt: now - i * 3_600_000,
      deletedAt: null,
      title: `[test] ${pick(i)} notes ${i}`,
      doc: null,
      content: `Generated page ${i}. `.repeat(40),
      parentId: null,
      pinned: false,
      sortKey: now - i,
    });
  }
  for (let s = 0; s < pages.length; s += CHUNK) await adapter.putMany("pages", pages.slice(s, s + CHUNK));
  await switchWorkspace(workspaceId);
}

export async function removeTestData() {
  if (!adapter) return;
  const { tables } = get();
  for (const table of ["tasks", "pages"] as const) {
    const ids = [...tables[table].values()].filter((r) => r.title.startsWith("[test] ")).map((r) => r.id);
    for (let s = 0; s < ids.length; s += 5000) await adapter.deleteMany(table, ids.slice(s, s + 5000));
  }
  await switchWorkspace(wsId());
}

// ---------------------------------------------------------------------------
// Pages: block documents and link relations

/**
 * Saves a page's document. Link relations are diffed in the same commit, so
 * backlinks are always consistent with the document that produced them.
 */
export function savePageDoc(id: Id, doc: DocNode, opts: { title?: string } = {}) {
  const before = getRecord("pages", id);
  if (!before) return;
  const now = Date.now();
  const after: Page = { ...before, doc, content: docToText(doc), updatedAt: now, ...(opts.title !== undefined ? { title: opts.title } : {}) };
  const changes: Change[] = [{ table: "pages", before, after }];
  const wanted = docLinks(doc);
  wanted.delete(id);
  const existing = new Map<Id, Relation>();
  for (const r of get().tables.relations.values()) {
    if (r.kind === "link" && r.fromId === id && !r.deletedAt) existing.set(r.toId, r);
  }
  for (const [toId, r] of existing) {
    if (!wanted.has(toId)) changes.push({ table: "relations", before: r, after: null });
  }
  for (const toId of wanted) {
    if (existing.has(toId)) continue;
    const rel: Relation = {
      id: newId(now), workspaceId: before.workspaceId, createdAt: now, updatedAt: now, deletedAt: null,
      kind: "link", fromType: "page", fromId: id, toType: "page", toId,
    };
    changes.push({ table: "relations", before: null, after: rel });
  }
  commit("Edit page", changes, { undoable: false });
}

/** Pages linking to `id` (backlinks). */
export function backlinksOf(id: Id): Page[] {
  const { tables } = get();
  const out: Page[] = [];
  for (const r of tables.relations.values()) {
    if (r.kind !== "link" || r.toId !== id || r.deletedAt) continue;
    const p = tables.pages.get(r.fromId);
    if (p && !p.deletedAt) out.push(p);
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Pages that mention `title` in plain text without linking to it. */
export function unlinkedMentionsOf(id: Id, title: string, limit = 20): Page[] {
  const t = title.trim().toLowerCase();
  if (t.length < 3) return [];
  const linked = new Set(backlinksOf(id).map((p) => p.id));
  const out: Page[] = [];
  for (const p of get().tables.pages.values()) {
    if (p.id === id || p.deletedAt || linked.has(p.id)) continue;
    if (p.content.toLowerCase().includes(t)) {
      out.push(p);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function descendantsOf(id: Id): Id[] {
  const byParent = new Map<Id, Id[]>();
  for (const p of get().tables.pages.values()) {
    if (p.parentId) (byParent.get(p.parentId) ?? byParent.set(p.parentId, []).get(p.parentId)!).push(p.id);
  }
  const out: Id[] = [];
  const stack = [...(byParent.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    out.push(next);
    stack.push(...(byParent.get(next) ?? []));
  }
  return out;
}

/** Soft-deletes a page and its live subpages together, so restore brings the subtree back. */
export function deletePageTree(id: Id): number {
  const now = Date.now();
  const ids = [id, ...descendantsOf(id).filter((d) => !getRecord("pages", d)?.deletedAt)];
  const changes: Change[] = [];
  for (const pid of ids) {
    const before = getRecord("pages", pid)!;
    changes.push({ table: "pages", before, after: { ...before, deletedAt: now, updatedAt: now } });
  }
  commit(ids.length > 1 ? "Delete pages" : "Delete page", changes);
  return ids.length;
}

// ---------------------------------------------------------------------------
// Trash

/** Restores a record; for pages, also the subpages deleted with it. */
export function restoreFromTrash(table: "pages" | "tasks", id: Id) {
  const rec = getRecord(table, id);
  if (!rec?.deletedAt) return;
  const ids = [id];
  if (table === "pages") {
    for (const d of descendantsOf(id)) if (getRecord("pages", d)?.deletedAt === rec.deletedAt) ids.push(d);
  }
  const now = Date.now();
  const changes: Change[] = ids.map((rid) => {
    const before = getRecord(table, rid)!;
    let after = { ...before, deletedAt: null, updatedAt: now } as AnyRecord;
    // Restoring under a parent that is still in the trash would hide it; lift to top level.
    if (table === "pages" && rid === id) {
      const parent = (after as Page).parentId ? getRecord("pages", (after as Page).parentId!) : null;
      if (parent?.deletedAt) after = { ...(after as Page), parentId: null };
    }
    return { table, before, after };
  });
  commit("Restore", changes);
}

/** Permanently deletes records and every relation that touches them. Not undoable. */
export function purge(items: Array<{ table: "pages" | "tasks"; id: Id }>) {
  const ids = new Set(items.map((i) => i.id));
  const changes: Change[] = [];
  for (const { table, id } of items) {
    const before = getRecord(table, id);
    if (before) changes.push({ table, before, after: null });
  }
  for (const r of get().tables.relations.values()) {
    if (ids.has(r.fromId) || ids.has(r.toId)) changes.push({ table: "relations", before: r, after: null });
  }
  commit("Delete permanently", changes, { undoable: false });
}

export function trashItems() {
  const { tables } = get();
  const pages = [...tables.pages.values()].filter((p) => p.deletedAt);
  const tasks = [...tables.tasks.values()].filter((t) => t.deletedAt);
  return { pages, tasks };
}

// ---------------------------------------------------------------------------
// Tags

const TAG_COLORS = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

export function findOrCreateTag(name: string): Tag {
  const clean = name.trim().replace(/^#/, "");
  for (const t of get().tables.tags.values()) {
    if (!t.deletedAt && t.name.toLowerCase() === clean.toLowerCase()) return t;
  }
  const now = Date.now();
  const tag: Tag = { ...base(now), name: clean, color: TAG_COLORS[get().tables.tags.size % TAG_COLORS.length]! };
  commit("Create tag", [{ table: "tags", before: null, after: tag }]);
  return tag;
}

export function tagsOf(entityId: Id): Tag[] {
  const { tables } = get();
  const out: Tag[] = [];
  for (const r of tables.relations.values()) {
    if (r.kind === "tag" && r.fromId === entityId && !r.deletedAt) {
      const t = tables.tags.get(r.toId);
      if (t && !t.deletedAt) out.push(t);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function taggedWith(tagId: Id): Page[] {
  const { tables } = get();
  const out: Page[] = [];
  for (const r of tables.relations.values()) {
    if (r.kind === "tag" && r.toId === tagId && !r.deletedAt && r.fromType === "page") {
      const p = tables.pages.get(r.fromId);
      if (p && !p.deletedAt) out.push(p);
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function addTag(pageId: Id, tag: Tag) {
  if (tagsOf(pageId).some((t) => t.id === tag.id)) return;
  const now = Date.now();
  const rel: Relation = { ...base(now), kind: "tag", fromType: "page", fromId: pageId, toType: "tag", toId: tag.id };
  commit("Add tag", [{ table: "relations", before: null, after: rel }]);
}

export function removeTag(pageId: Id, tagId: Id) {
  const changes: Change[] = [];
  for (const r of get().tables.relations.values()) {
    if (r.kind === "tag" && r.fromId === pageId && r.toId === tagId && !r.deletedAt) changes.push({ table: "relations", before: r, after: null });
  }
  commit("Remove tag", changes);
}

/** Converts a Phase 1 plain-text page to a block document on first open. */
export function ensurePageDoc(id: Id): DocNode {
  const p = getRecord("pages", id)!;
  return p.doc ?? textToDoc(p.content);
}

// ---------------------------------------------------------------------------
// Attachments

export async function saveAttachment(file: Blob): Promise<string> {
  if (!adapter) throw new Error("Data not initialised");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const id = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  // Content-addressed: identical files are stored once.
  if (!(await adapter.getAttachment(id))) await adapter.putAttachment(id, bytes, file.type || "application/octet-stream");
  return id;
}

const attachmentUrls = new Map<string, Promise<string | null>>();
/** Object URL for an attachment, cached for the session. */
export function attachmentUrl(id: string): Promise<string | null> {
  let p = attachmentUrls.get(id);
  if (!p) {
    p = (adapter?.getAttachment(id) ?? Promise.resolve(null)).then((a) =>
      a ? URL.createObjectURL(new Blob([a.bytes as BlobPart], { type: a.mime })) : null,
    );
    attachmentUrls.set(id, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Backups, export and import

export interface WorkspaceSnapshot {
  workspace: Workspace;
  tasks: Task[];
  pages: Page[];
  captures: Capture[];
  relations: Relation[];
  tags: Tag[];
}
export interface BackupFile {
  format: "base-backup";
  version: 2;
  createdAt: string;
  workspaces: WorkspaceSnapshot[];
}

async function snapshot(workspaceIds?: Id[]): Promise<BackupFile> {
  if (!adapter) throw new Error("Data not initialised");
  await flushWrites();
  const all = await adapter.listWorkspaces();
  const chosen = all.filter((w) => !w.archivedAt && (!workspaceIds || workspaceIds.includes(w.id)));
  const workspaces: WorkspaceSnapshot[] = [];
  for (const ws of chosen) {
    const [tasks, pages, captures, relations, tags] = await Promise.all([
      adapter.list("tasks", ws.id), adapter.list("pages", ws.id), adapter.list("captures", ws.id),
      adapter.list("relations", ws.id), adapter.list("tags", ws.id),
    ]);
    workspaces.push({ workspace: ws, tasks, pages, captures, relations, tags });
  }
  return { format: "base-backup", version: 2, createdAt: new Date().toISOString(), workspaces };
}

const AUTO_KEEP = 10;
const AUTO_EVERY = 24 * 3600_000;

export async function createBackup(reason: BackupMeta["reason"]): Promise<BackupMeta> {
  if (!adapter) throw new Error("Data not initialised");
  const snap = await snapshot();
  const json = JSON.stringify(snap);
  const records = snap.workspaces.reduce((n, w) => n + w.tasks.length + w.pages.length + w.captures.length + w.relations.length + w.tags.length, 0);
  const meta: BackupMeta = { id: newId(), createdAt: Date.now(), reason, workspaces: snap.workspaces.length, records, bytes: json.length };
  await adapter.putBackup(meta, json);
  if (reason === "auto") {
    const autos = (await adapter.listBackups()).filter((b) => b.reason === "auto");
    for (const old of autos.slice(AUTO_KEEP)) await adapter.deleteBackup(old.id);
  }
  return meta;
}

export function listBackups() {
  return adapter ? adapter.listBackups() : Promise.resolve([]);
}
export function deleteBackup(id: Id) {
  return adapter?.deleteBackup(id);
}

/** Takes a daily automatic backup, a few seconds after startup so it never competes with first paint. */
export function scheduleAutoBackup(delayMs = 8000) {
  setTimeout(async () => {
    try {
      const last = (await listBackups()).find((b) => b.reason === "auto");
      if (!last || Date.now() - last.createdAt > AUTO_EVERY) await createBackup("auto");
    } catch (err) {
      console.error("[base] auto backup failed", err);
    }
  }, delayMs);
}

export async function exportWorkspaceJson(): Promise<string> {
  const id = get().activeWorkspaceId;
  return JSON.stringify(await snapshot(id ? [id] : undefined), null, 2);
}

/**
 * Imports a backup or export as *new* workspaces. Every id is remapped, so a
 * restore never overwrites or collides with existing data.
 */
export async function importBackupJson(json: string, label = "restored"): Promise<Workspace[]> {
  if (!adapter) throw new Error("Data not initialised");
  const parsed = JSON.parse(json) as { format?: string; workspaces?: WorkspaceSnapshot[]; workspace?: Workspace };
  let snaps: WorkspaceSnapshot[];
  if (parsed.format === "base-backup" && Array.isArray(parsed.workspaces)) snaps = parsed.workspaces;
  else if (parsed.format === "base-workspace" && parsed.workspace) {
    // Phase 1 single-workspace export.
    const p = parsed as unknown as WorkspaceSnapshot;
    snaps = [{ workspace: p.workspace, tasks: p.tasks ?? [], pages: p.pages ?? [], captures: p.captures ?? [], relations: [], tags: [] }];
  } else throw new Error("Not a Base backup file");

  const created: Workspace[] = [];
  for (const snap of snaps) {
    const map = new Map<Id, Id>();
    const remap = (id: Id | null) => (id ? (map.get(id) ?? id) : id);
    const fresh = (id: Id) => {
      const n = newId();
      map.set(id, n);
      return n;
    };
    const stamp = new Date().toISOString().slice(0, 10);
    const ws = await createWorkspace(`${snap.workspace.name} (${label} ${stamp})`);
    for (const t of TABLES) for (const r of (snap as unknown as Record<TableName, AnyRecord[]>)[t] ?? []) fresh(r.id);
    const fix = <T extends AnyRecord>(r: T): T => ({ ...r, id: map.get(r.id)!, workspaceId: ws.id });
    await adapter.putMany("tasks", snap.tasks.map((t) => ({ ...fix(t), parentId: remap(t.parentId) })));
    await adapter.putMany("pages", snap.pages.map((p) => ({ ...fix(p), doc: remapDocLinks(p.doc ?? null, map), parentId: remap(p.parentId) })));
    await adapter.putMany("captures", snap.captures.map(fix));
    await adapter.putMany("tags", snap.tags.map(fix));
    await adapter.putMany("relations", snap.relations.map((r) => ({ ...fix(r), fromId: remap(r.fromId)!, toId: remap(r.toId)! })));
    created.push(ws);
  }
  return created;
}

export async function restoreBackup(id: Id): Promise<Workspace[]> {
  if (!adapter) throw new Error("Data not initialised");
  const json = await adapter.readBackup(id);
  if (!json) throw new Error("Backup not found");
  return importBackupJson(json, "restored");
}
