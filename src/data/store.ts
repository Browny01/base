import { create } from "zustand";
import type { Capture, CaptureKind, Id, Page, Task, TableMap, TableName, Workspace } from "@/domain/types";
import { TABLES } from "@/domain/types";
import { newId } from "@/domain/ids";
import { today } from "@/domain/dates";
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

const emptyTables = (): Tables => ({ tasks: new Map(), pages: new Map(), captures: new Map() });

export const useData = create<DataState>(() => ({
  status: "loading",
  error: null,
  adapterKind: null,
  workspaces: [],
  activeWorkspaceId: null,
  tables: emptyTables(),
  versions: { tasks: 0, pages: 0, captures: 0 },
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
  const [tasks, pages, captures] = await Promise.all([
    adapter.list("tasks", id),
    adapter.list("pages", id),
    adapter.list("captures", id),
  ]);
  const tables = emptyTables();
  for (const t of tasks) tables.tasks.set(t.id, t);
  for (const p of pages) tables.pages.set(p.id, p);
  for (const c of captures) tables.captures.set(c.id, c);
  undoStack.length = 0;
  redoStack.length = 0;
  const v = get().versions;
  set({
    activeWorkspaceId: id,
    tables,
    versions: { tasks: v.tasks + 1, pages: v.pages + 1, captures: v.captures + 1 },
    canUndo: false,
    canRedo: false,
  });
  safeLocal(() => localStorage.setItem(LAST_WS_KEY, id));
  if (import.meta.env.DEV) {
    console.debug(`[base] workspace loaded in ${(performance.now() - started).toFixed(1)}ms`, {
      tasks: tasks.length,
      pages: pages.length,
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

export function commit(label: string, changes: Change[], opts: { undoable?: boolean } = {}) {
  if (!changes.length) return;
  apply(changes, "forward");
  persist(changes, "forward");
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
  redoStack.push(batch);
  set({ canUndo: undoStack.length > 0, canRedo: true });
  return batch.label;
}

export function redo(): string | null {
  const batch = redoStack.pop();
  if (!batch) return null;
  apply(batch.changes, "forward");
  persist(batch.changes, "forward");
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
      content:
        "Base keeps your tasks, notes and plans in one local-first workspace.\n\n" +
        "A few things to try:\n" +
        "• ⌘K / Ctrl K opens the command palette — navigate, create and change settings.\n" +
        "• Q captures anything into the Inbox without leaving what you're doing.\n" +
        "• ? lists every keyboard shortcut.\n" +
        "• ⌘\\ / Ctrl \\ collapses the sidebar; ⌘. / Ctrl . toggles the inspector.\n\n" +
        "Everything is stored on this device. Nothing is sent anywhere.",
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

/** Full JSON export of the active workspace, including soft-deleted records. */
export function exportWorkspaceJson(): string {
  const { tables, workspaces, activeWorkspaceId } = get();
  return JSON.stringify(
    {
      format: "base-workspace",
      version: 1,
      exportedAt: new Date().toISOString(),
      workspace: workspaces.find((w) => w.id === activeWorkspaceId),
      tasks: [...tables.tasks.values()],
      pages: [...tables.pages.values()],
      captures: [...tables.captures.values()],
    },
    null,
    2,
  );
}
