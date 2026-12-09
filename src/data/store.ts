import { create } from "zustand";
import type {
  Activity, Area, BackupMeta, CalendarEvent, Capture, CaptureKind, DocNode, EntityType, ExternalCalendar, HomeWidget, Id, Milestone, Page,
  PageVersion, Project, Relation, SyncedBlock, Tag, Task, TableMap, TableName, TimeEntry, Workspace,
  Goal, Habit, HabitLog, JournalKind, Routine,
  BuiltinTarget, Collection, DbRecord, PropertyDef, RecordValues, SelectOption, ViewDef,
  Account, Budget, Interaction, LearningItem, Opportunity, Person, RecurringItem, Resource, SavingsGoal, Skill, Transaction,
} from "@/domain/types";
import { buildFinanceIndex, dueDates, type FinanceIndex, type PlannedTxn, TRANSFER } from "@/domain/finance";
import { convert as convertMoney, formatMoney, type FxSettings } from "@/domain/money";
import { lastContactIndex } from "@/domain/people";
import {
  convertValue, createResolver, isBuiltin, newProperty, newView, parseCsv, planCsvImport, PROPERTY_TYPES, recordTitle, titleProp,
  type BuiltinRecord, type DbContext, type Resolver,
} from "@/domain/database";
import { goalProgress, type GoalContext } from "@/domain/goals";
import { habitStats, nextTapValue, type HabitStats } from "@/domain/habits";
import { journalTemplate, isReview, kindLabel, periodLabel, periodOf } from "@/domain/journal";
import { buildReview, type ReviewSummary } from "@/domain/review";
import { exportIcs, parseIcs, type IcsParseResult } from "@/domain/ics";
import { TABLES } from "@/domain/types";
import { newId } from "@/domain/ids";
import { today } from "@/domain/dates";
import { docLinks, docToText, remapDocLinks, textToDoc } from "@/domain/doc";
import { nextOccurrence } from "@/domain/recurrence";
import { addDays, formatLongDate, parseLocalDate } from "@/domain/dates";
import { BUILTIN_TEMPLATES } from "@/domain/templates";
import type { StorageAdapter } from "./adapter";
import { byId, same } from "./syncMerge";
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

const emptyTables = (): Tables => Object.fromEntries(TABLES.map((t) => [t, new Map()])) as unknown as Tables;
const zeroVersions = (): Record<TableName, number> => Object.fromEntries(TABLES.map((t) => [t, 0])) as Record<TableName, number>;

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

// ---------------------------------------------------------------------------
// Workspace loading: cached snapshot first, tables reconciled in the background

const CACHE_VERSION = 1;
let loadSeq = 0;
/** Records changed since the cached snapshot was shown; they win over the background read. */
let touchedSinceCache: Map<TableName, Set<Id>> | null = null;
let hydrated: Promise<void> = Promise.resolve();

/** Resolves when the active workspace has been read from its tables (not just the cache). */
export function whenHydrated() {
  return hydrated;
}

function showTables(id: Id, rows: Record<string, AnyRecord[]>, resetHistory: boolean) {
  const tables = emptyTables();
  for (const t of TABLES) {
    const map = tables[t] as Map<Id, AnyRecord>;
    for (const r of rows[t] ?? []) map.set(r.id, r);
  }
  if (resetHistory) {
    undoStack.length = 0;
    redoStack.length = 0;
  }
  const versions = { ...get().versions };
  for (const t of TABLES) versions[t] += 1;
  set({ activeWorkspaceId: id, tables, versions, ...(resetHistory ? { canUndo: false, canRedo: false } : {}) });
  for (const l of loadListeners) l(id);
}

export async function switchWorkspace(id: Id, opts: { fresh?: boolean } = {}) {
  if (!adapter) throw new Error("Data not initialised");
  const a = adapter;
  const seq = ++loadSeq;
  const started = performance.now();
  performance.mark("base:ws-read-start");
  safeLocal(() => localStorage.setItem(LAST_WS_KEY, id));

  let fromCache = false;
  if (!opts.fresh) {
    try {
      const json = await a.readWorkspaceCache(id);
      const c = json ? (JSON.parse(json) as { v: number; ws: Id; tables: Record<string, AnyRecord[]> }) : null;
      if (seq !== loadSeq) return;
      if (c && c.v === CACHE_VERSION && c.ws === id) {
        touchedSinceCache = new Map();
        showTables(id, c.tables, true);
        fromCache = true;
        performance.mark("base:ws-cache-shown");
      }
    } catch (err) {
      console.warn("[base] workspace cache unreadable; loading tables", err);
    }
  }

  const readTables = async () => {
    const loaded = await Promise.all(TABLES.map((t) => a.list(t, id)));
    performance.mark("base:ws-read-end");
    if (seq !== loadSeq) return;
    const rows: Record<string, AnyRecord[]> = {};
    TABLES.forEach((t, i) => (rows[t] = loaded[i]!));
    if (fromCache && touchedSinceCache) {
      // Keep anything edited while the cached snapshot was on screen.
      const cur = get().tables;
      for (const [t, ids] of touchedSinceCache) {
        const byId = new Map(rows[t]!.map((r) => [r.id, r]));
        for (const rid of ids) {
          const live = (cur[t] as Map<Id, AnyRecord>).get(rid);
          if (live) byId.set(rid, live);
          else byId.delete(rid);
        }
        rows[t] = [...byId.values()];
      }
    }
    touchedSinceCache = null;
    showTables(id, rows, !fromCache);
    performance.mark("base:ws-applied");
    if (import.meta.env.DEV) {
      console.debug(`[base] workspace ${fromCache ? "reconciled" : "loaded"} in ${(performance.now() - started).toFixed(1)}ms`);
    }
    // Refresh the snapshot once per load; also on hide (see watchCacheWrites).
    // After bulk changes (fresh loads) write it now so a reload can't show the old state.
    if (opts.fresh) await writeCache();
    else setTimeout(() => void writeCache(), 1500);
  };

  hydrated = readTables();
  if (!fromCache) await hydrated;
}

async function writeCache() {
  const a = adapter;
  const { activeWorkspaceId: ws, tables } = get();
  if (!a || !ws || touchedSinceCache) return;
  const out: Record<string, AnyRecord[]> = {};
  for (const t of TABLES) out[t] = [...(tables[t] as Map<Id, AnyRecord>).values()];
  try {
    await a.writeWorkspaceCache(ws, JSON.stringify({ v: CACHE_VERSION, ws, savedAt: Date.now(), tables: out }));
  } catch (err) {
    console.warn("[base] couldn't write workspace cache", err);
  }
}

/** Writes the startup snapshot when the window is hidden (the cheapest moment to pay for it). */
export function watchCacheWrites() {
  let dirty = false;
  onCommit(() => (dirty = true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && dirty) {
      dirty = false;
      void writeCache();
    }
  });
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
    if (touchedSinceCache) (touchedSinceCache.get(c.table) ?? touchedSinceCache.set(c.table, new Set()).get(c.table)!).add(id);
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
  const writing = writeChain
    .then(async () => {
      for (const t of TABLES) {
        const p = puts.get(t);
        if (p) await a.putMany(t, p as never);
        const d = dels.get(t);
        if (d) await a.deleteMany(t, d);
      }
    });
  writeChain = writing.catch((err) => {
    console.error("[base] write failed", err);
    toast({ title: "Couldn't save changes", description: String(err?.message ?? err), tone: "danger" });
  });
  return writing;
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

const ENTITY_OF: Partial<Record<TableName, EntityType>> = {
  tasks: "task", pages: "page", projects: "project", events: "event", goals: "goal", habits: "habit", routines: "routine",
  collections: "collection", dbRecords: "record",
  people: "person", opportunities: "opportunity", skills: "skill", learningItems: "learning", accounts: "account", resources: "resource",
};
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
  if (!done && t.recurrence) return completeRecurring(t);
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
  await switchWorkspace(workspaceId, { fresh: true });
}

/** A "[test] Orders" database with `count` records and a formula, for performance testing. */
export async function generateTestDatabase(count: number) {
  if (!adapter) return;
  const workspaceId = wsId();
  const now = Date.now();
  const title = newProperty("title", "Order");
  const amount = newProperty("currency", "Amount", { currency: "USD", decimals: 2 });
  const qty = newProperty("number", "Qty");
  const stage = newProperty("status", "Stage");
  const region = newProperty("select", "Region", { options: ["North", "South", "East", "West", "Online"].map((name, i) => ({ id: newId(now + i), name, color: ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0"][i]! })) });
  const due = newProperty("date", "Due");
  const paid = newProperty("checkbox", "Paid");
  const total = newProperty("formula", "Total", { formula: 'prop("Amount") * prop("Qty")' });
  const properties = [title, amount, qty, stage, region, due, paid, total];
  const id = newId(now);
  const draft = { id, properties } as Collection;
  const collection: Collection = {
    id, workspaceId, createdAt: now, updatedAt: now, deletedAt: null, name: "[test] Orders", icon: null, color: "#5e7cf0", description: "Generated for performance testing.",
    properties,
    views: [
      { ...newView("table", draft, "All"), visible: properties.slice(1).map((p) => p.id), aggregates: { [amount.id]: "sum" } },
      { ...newView("board", draft, "By stage"), groupBy: stage.id },
    ],
    templates: [], layout: { order: [], hidden: [] }, sortKey: now, archivedAt: null,
  };
  await adapter.putMany("collections", [collection]);
  const t0 = today();
  const CHUNK = 5000;
  for (let start = 0; start < count; start += CHUNK) {
    const batch: DbRecord[] = [];
    for (let i = start; i < Math.min(count, start + CHUNK); i++) {
      batch.push({
        id: newId(now - i - 2_000_000), workspaceId, createdAt: now - i * 60_000, updatedAt: now - i * 60_000, deletedAt: null, collectionId: id, pageId: null, sortKey: i,
        values: {
          [title.id]: `Order ${String(i).padStart(6, "0")}`,
          [amount.id]: ((i * 7919) % 50_000) + 99,
          [qty.id]: (i % 9) + 1,
          [stage.id]: stage.options![i % 3]!.id,
          [region.id]: region.options![i % 5]!.id,
          [due.id]: addDays(t0, (i % 120) - 60),
          ...(i % 4 === 0 ? { [paid.id]: true } : {}),
        },
      });
    }
    await adapter.putMany("dbRecords", batch);
  }
  await switchWorkspace(workspaceId, { fresh: true });
  return id;
}

export async function removeTestData() {
  if (!adapter) return;
  const { tables } = get();
  for (const table of ["tasks", "pages"] as const) {
    const ids = [...tables[table].values()].filter((r) => r.title.startsWith("[test] ")).map((r) => r.id);
    for (let s = 0; s < ids.length; s += 5000) await adapter.deleteMany(table, ids.slice(s, s + 5000));
  }
  const testCollections = new Set([...tables.collections.values()].filter((c) => c.name.startsWith("[test] ")).map((c) => c.id));
  const recs = [...tables.dbRecords.values()].filter((r) => testCollections.has(r.collectionId)).map((r) => r.id);
  for (let s = 0; s < recs.length; s += 5000) await adapter.deleteMany("dbRecords", recs.slice(s, s + 5000));
  await adapter.deleteMany("collections", [...testCollections]);
  await removeTestFinance();
  await switchWorkspace(wsId(), { fresh: true });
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
  maybeSnapshot(before, now);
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
  const names = [title, ...(getRecord("pages", id)?.aliases ?? [])].map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 3);
  if (!names.length) return [];
  const linked = new Set(backlinksOf(id).map((p) => p.id));
  const out: Page[] = [];
  for (const p of get().tables.pages.values()) {
    if (p.id === id || p.deletedAt || linked.has(p.id)) continue;
    const text = p.content.toLowerCase();
    if (names.some((n) => text.includes(n))) {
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
export type TrashTable = "pages" | "tasks" | "collections" | "dbRecords" | "people" | "opportunities" | "skills" | "learningItems" | "resources" | "accounts";

export function restoreFromTrash(table: TrashTable, id: Id) {
  const rec = getRecord(table, id);
  if (!rec?.deletedAt) return;
  const ids = [id];
  if (table === "pages") {
    for (const d of descendantsOf(id)) if (getRecord("pages", d)?.deletedAt === rec.deletedAt) ids.push(d);
  }
  const now = Date.now();
  const extra: Change[] = [];
  // An account comes back with the transactions deleted along with it.
  if (table === "accounts") {
    for (const t of get().tables.transactions.values()) {
      if (t.accountId === id && t.deletedAt === rec.deletedAt) extra.push({ table: "transactions", before: t, after: { ...t, deletedAt: null, updatedAt: now } });
    }
  }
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
  commit("Restore", [...changes, ...extra]);
}

/** Permanently deletes records and every relation that touches them. Not undoable. */
export function purge(items: Array<{ table: TrashTable; id: Id }>) {
  const ids = new Set(items.map((i) => i.id));
  const changes: Change[] = [];
  for (const { table, id } of items) {
    const before = getRecord(table, id);
    if (before) changes.push({ table, before, after: null });
    // A database takes its records (and their bodies) with it.
    if (table === "collections") for (const r of get().tables.dbRecords.values()) if (r.collectionId === id) changes.push({ table: "dbRecords", before: r, after: null });
    // An account takes the transactions deleted with it.
    if (table === "accounts") for (const t of get().tables.transactions.values()) if (t.accountId === id && t.deletedAt) changes.push({ table: "transactions", before: t, after: null });
  }
  for (const ch of [...changes]) {
    if (ch.table !== "dbRecords") continue;
    const pid = (ch.before as DbRecord).pageId;
    const page = pid ? getRecord("pages", pid) : undefined;
    if (page) (changes.push({ table: "pages", before: page, after: null }), ids.add(page.id));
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
  const collections = [...tables.collections.values()].filter((c) => c.deletedAt);
  // Records deleted with their database are listed under it, not one by one.
  const records = [...tables.dbRecords.values()].filter((r) => r.deletedAt && !tables.collections.get(r.collectionId)?.deletedAt);
  const deleted = <T extends TableName>(t: T) => [...tables[t].values()].filter((r) => r.deletedAt) as TableMap[T][];
  return {
    pages, tasks, collections, records,
    people: deleted("people"), opportunities: deleted("opportunities"), skills: deleted("skills"), learningItems: deleted("learningItems"),
    resources: deleted("resources"), accounts: deleted("accounts"),
  };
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

export type WorkspaceSnapshot = { workspace: Workspace } & Partial<{ [K in TableName]: TableMap[K][] }>;
export interface BackupFile {
  format: "base-backup";
  version: 2 | 3;
  createdAt: string;
  workspaces: WorkspaceSnapshot[];
}

async function snapshot(workspaceIds?: Id[]): Promise<BackupFile> {
  if (!adapter) throw new Error("Data not initialised");
  await flushWrites();
  const a = adapter;
  const all = await a.listWorkspaces();
  const chosen = all.filter((w) => !w.archivedAt && (!workspaceIds || workspaceIds.includes(w.id)));
  const workspaces: WorkspaceSnapshot[] = [];
  for (const ws of chosen) {
    const lists = await Promise.all(TABLES.map((t) => a.list(t, ws.id)));
    const snap: WorkspaceSnapshot = { workspace: ws };
    TABLES.forEach((t, i) => ((snap as Record<string, unknown>)[t] = lists[i]));
    workspaces.push(snap);
  }
  return { format: "base-backup", version: 3, createdAt: new Date().toISOString(), workspaces };
}

/** Read only durable records. The guard detects edits while a cloud request is in flight. */
export async function readSyncWorkspace(id: Id) {
  await whenHydrated();
  const state = get();
  const guard = () => get().activeWorkspaceId === id && get().versions === state.versions &&
    get().workspaces.find((w) => w.id === id) === state.workspaces.find((w) => w.id === id);
  const data = (await snapshot([id])).workspaces[0];
  if (!data || !guard()) throw new Error("Workspace changed during sync. Retrying shortly.");
  return { data, guard };
}

/** Update only records changed by the incoming snapshot, through the ordered write queue. */
export async function applySyncWorkspace(
  data: WorkspaceSnapshot,
  previous?: Awaited<ReturnType<typeof readSyncWorkspace>>,
) {
  const a = adapter;
  if (!a) throw new Error("Data not initialised");
  const id = data.workspace.id;
  if (previous ? !previous.guard() : (await a.listWorkspaces()).some((w) => w.id === id)) {
    throw new Error("Workspace changed during sync. Retrying shortly.");
  }

  const changes: Change[] = [];
  for (const table of TABLES) {
    const before = byId<AnyRecord>(previous?.data[table]);
    const after = byId<AnyRecord>(data[table]);
    for (const rowId of new Set([...before.keys(), ...after.keys()])) {
      const oldRow = before.get(rowId);
      const newRow = after.get(rowId);
      if (!same(oldRow, newRow)) changes.push({ table, before: oldRow ?? null, after: newRow ?? null });
    }
  }

  const active = get().activeWorkspaceId === id;
  if (active && changes.length) {
    apply(changes, "forward");
    notify(changes);
  }
  if (changes.length) await persist(changes, "forward");
  if (!same(previous?.data.workspace, data.workspace)) {
    const current = get().workspaces.find((w) => w.id === id);
    // A concurrent rename or settings edit remains local and syncs on the next pass.
    if (same(current, previous?.data.workspace)) {
      await a.putWorkspace(data.workspace);
      if (get().workspaces.find((w) => w.id === id) === current) {
        set({ workspaces: [...get().workspaces.filter((w) => w.id !== id), data.workspace]
          .sort((x, y) => x.sortKey - y.sortKey) });
      }
    }
  }
  if (active) await writeCache();
}

export function readSyncAttachment(id: Id) {
  return adapter?.getAttachment(id);
}

export async function storeSyncAttachment(id: Id, file: Blob) {
  if (await saveAttachment(file) !== id) throw new Error("Cloud file failed its integrity check.");
  attachmentUrls.delete(id);
}

const AUTO_KEEP = 10;
const AUTO_EVERY = 24 * 3600_000;

export async function createBackup(reason: BackupMeta["reason"], extra?: WorkspaceSnapshot): Promise<BackupMeta> {
  if (!adapter) throw new Error("Data not initialised");
  const snap = await snapshot();
  if (extra) snap.workspaces.push(extra);
  const json = JSON.stringify(snap);
  const records = snap.workspaces.reduce((n, w) => n + TABLES.reduce((m, t) => m + (w[t]?.length ?? 0), 0), 0);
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

/** Fields that hold ids of other records and must follow the remap on import. */
const REF_FIELDS: Partial<Record<TableName, string[]>> = {
  tasks: ["parentId", "projectId", "milestoneId", "assigneeId", "skillId"],
  pages: ["parentId", "projectId", "recordId"],
  projects: ["briefPageId", "areaId", "goalId"],
  milestones: ["projectId"],
  events: ["taskId", "calendarId", "seriesId"],
  areas: ["parentId"],
  timeEntries: ["taskId", "projectId", "habitId", "goalId", "skillId", "learningId"],
  relations: ["fromId", "toId"],
  goals: ["parentId"],
  habits: ["goalId"],
  habitLogs: ["habitId"],
  dbRecords: ["collectionId", "pageId"],
  people: ["orgId"],
  interactions: ["personIds", "pageId", "projectId"],
  opportunities: ["personId", "orgId", "projectId"],
  skills: ["goalId", "projectIds", "pageId"],
  learningItems: ["skillIds", "pageId"],
  transactions: ["accountId", "projectId", "personId", "recurringId", "transferId"],
  recurring: ["accountId", "projectId"],
  savingsGoals: ["accountId", "goalId"],
};

/**
 * Imports a backup or export as *new* workspaces. Every id is remapped, so a
 * restore never overwrites or collides with existing data.
 */
export async function importBackupJson(json: string, label = "restored"): Promise<Workspace[]> {
  if (!adapter) throw new Error("Data not initialised");
  const parsed = JSON.parse(json) as { format?: string; workspaces?: WorkspaceSnapshot[]; workspace?: Workspace };
  let snaps: WorkspaceSnapshot[];
  if (parsed.format === "base-backup" && Array.isArray(parsed.workspaces)) snaps = parsed.workspaces;
  else if (parsed.format === "base-workspace" && parsed.workspace) snaps = [parsed as unknown as WorkspaceSnapshot]; // Phase 1 export
  else throw new Error("Not a Base backup file");

  const created: Workspace[] = [];
  for (const snap of snaps) {
    const map = new Map<Id, Id>();
    for (const t of TABLES) for (const r of (snap[t] ?? []) as AnyRecord[]) map.set(r.id, newId());
    const stamp = new Date().toISOString().slice(0, 10);
    const ws = await createWorkspace(`${snap.workspace.name} (${label} ${stamp})`);
    if (snap.workspace.iconImage) await updateWorkspace(ws.id, { iconImage: snap.workspace.iconImage });
    if (snap.workspace.home) await updateWorkspace(ws.id, { home: snap.workspace.home });
    if (snap.workspace.finance) await updateWorkspace(ws.id, { finance: snap.workspace.finance });
    if (snap.workspace.insights) {
      const priorities = Object.fromEntries(Object.entries(snap.workspace.insights.priorities).map(([k, v]) => {
        const [dim, id] = k.split(":");
        return [`${dim}:${map.get(id ?? "") ?? id}`, v];
      }));
      await updateWorkspace(ws.id, { insights: { ...snap.workspace.insights, priorities } });
    }
    for (const t of TABLES) {
      const rows = (snap[t] ?? []) as AnyRecord[];
      if (!rows.length) continue;
      const fixed = rows.map((r) => {
        const out: Record<string, unknown> = { ...r, id: map.get(r.id)!, workspaceId: ws.id };
        for (const f of REF_FIELDS[t] ?? []) {
          const v = out[f];
          if (typeof v === "string") out[f] = map.get(v) ?? v;
          else if (Array.isArray(v)) out[f] = v.map((x) => (typeof x === "string" ? (map.get(x) ?? x) : x));
        }
        if (t === "skills" && Array.isArray(out.roadmap)) {
          out.roadmap = (out.roadmap as Skill["roadmap"]).map((st) => ({ ...st, taskId: st.taskId ? (map.get(st.taskId) ?? st.taskId) : null }));
        }
        if ((t === "pages" || t === "syncedBlocks") && out.doc) out.doc = remapDocLinks(out.doc as DocNode, map);
        // Relation values (record ids) and relation targets (collection ids) follow the remap too.
        const remapIds = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? (map.get(x) ?? x) : x)) : v);
        if (t === "dbRecords" && out.values) out.values = Object.fromEntries(Object.entries(out.values as RecordValues).map(([k, v]) => [k, remapIds(v)]));
        if (t === "collections") {
          const col = out as unknown as Collection;
          out.properties = col.properties.map((p) => (p.relation && !isBuiltin(p.relation.target) ? { ...p, relation: { ...p.relation, target: map.get(p.relation.target) ?? p.relation.target } } : p));
          out.templates = col.templates.map((tp) => ({ ...tp, values: Object.fromEntries(Object.entries(tp.values).map(([k, v]) => [k, remapIds(v)])) }));
        }
        if (t === "routines" && Array.isArray(out.steps)) {
          out.steps = (out.steps as Routine["steps"]).map((st) => ({ ...st, habitId: st.habitId ? (map.get(st.habitId) ?? st.habitId) : null }));
        }
        return out as unknown as AnyRecord;
      });
      for (let i = 0; i < fixed.length; i += 5000) await adapter.putMany(t, fixed.slice(i, i + 5000) as never);
    }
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

/** Re-reads one table from storage (another window — the desktop capture window — wrote to it). */
export async function reloadTable(table: TableName) {
  const ws = get().activeWorkspaceId;
  if (!adapter || !ws) return;
  const rows = await adapter.list(table, ws);
  const map = get().tables[table] as Map<Id, AnyRecord>;
  map.clear();
  for (const r of rows) map.set(r.id, r);
  set({ versions: { ...get().versions, [table]: get().versions[table] + 1 } });
}

// ---------------------------------------------------------------------------
// Recurring tasks

/** Completing a recurring task completes this instance and creates the next one, in one undo step. */
function completeRecurring(t: Task) {
  const now = Date.now();
  const rule = t.recurrence!;
  const t0 = today();
  const anchor = rule.from === "completion" ? t0 : (t.dueDate ?? t0);
  const after = rule.from === "completion" ? t0 : (t.dueDate ?? t0);
  const nextDue = nextOccurrence(rule, anchor, after);
  const shift = t.dueDate ? Math.round((parseLocalDate(nextDue).getTime() - parseLocalDate(t.dueDate).getTime()) / 86_400_000) : 0;
  const next: Task = {
    ...t,
    id: newId(now),
    createdAt: now,
    updatedAt: now,
    status: "todo",
    completedAt: null,
    dueDate: nextDue,
    startDate: t.startDate ? addDays(t.startDate, shift) : null,
    remindAt: t.remindAt ? t.remindAt + shift * 86_400_000 : null,
  };
  const done: Task = { ...t, status: "done", completedAt: now, updatedAt: now, recurrence: null };
  commit("Complete recurring task", [
    { table: "tasks", before: t, after: done },
    { table: "tasks", before: null, after: next },
  ]);
  return next;
}

// ---------------------------------------------------------------------------
// Page versions

const VERSION_EVERY = 10 * 60_000;
const lastVersionAt = new Map<Id, number>();

/** Snapshots the page's previous state at most every 10 minutes of editing. */
function maybeSnapshot(before: Page, now: number) {
  const a = adapter;
  if (!a || !before.doc) return;
  if (now - (lastVersionAt.get(before.id) ?? 0) < VERSION_EVERY) return;
  lastVersionAt.set(before.id, now);
  const v: PageVersion = { id: newId(now), workspaceId: before.workspaceId, pageId: before.id, at: before.updatedAt, title: before.title, doc: before.doc };
  writeChain = writeChain.then(() => a.putPageVersion(v)).catch((e) => console.error("[base] version", e));
}

export function listPageVersions(pageId: Id, limit = 50): Promise<PageVersion[]> {
  return adapter ? flushWrites().then(() => adapter!.listPageVersions(pageId, limit)) : Promise.resolve([]);
}

/** Restores a version. The current state is snapshotted first, so restoring is itself reversible. */
export function restorePageVersion(v: PageVersion) {
  const cur = getRecord("pages", v.pageId);
  if (!cur) return;
  lastVersionAt.delete(v.pageId);
  savePageDoc(v.pageId, v.doc ?? { type: "doc", content: [{ type: "paragraph" }] }, { title: v.title });
}

// ---------------------------------------------------------------------------
// Daily notes, aliases, templates

export function dailyNoteFor(date: string): Page | undefined {
  for (const p of get().tables.pages.values()) if (p.dailyDate === date && !p.deletedAt) return p;
  return undefined;
}

export function getOrCreateDailyNote(date: string): Page {
  const existing = dailyNoteFor(date);
  if (existing) return existing;
  const doc = BUILTIN_TEMPLATES.find((t) => t.id === "daily")!.doc();
  return createPage({ title: formatLongDate(parseLocalDate(date)), dailyDate: date, doc, content: docToText(doc), sortKey: -parseLocalDate(date).getTime() });
}

export function setAliases(pageId: Id, aliases: string[]) {
  const clean = [...new Set(aliases.map((a) => a.trim()).filter(Boolean))];
  patchRecord("pages", pageId, { aliases: clean }, "Edit aliases");
}

export function setTemplate(pageId: Id, isTemplate: boolean) {
  patchRecord("pages", pageId, { isTemplate }, isTemplate ? "Make template" : "Remove template");
}

export function createPageFromTemplate(doc: DocNode, title = "", extra: Partial<Page> = {}): Page {
  const copy = structuredClone(doc);
  return createPage({ title, doc: copy, content: docToText(copy), ...extra });
}

// ---------------------------------------------------------------------------
// Synced blocks

export function createSyncedBlock(doc: DocNode): SyncedBlock {
  const now = Date.now();
  const block: SyncedBlock = { ...base(now), doc, content: docToText(doc) };
  commit("Create synced block", [{ table: "syncedBlocks", before: null, after: block }]);
  return block;
}

export function saveSyncedBlock(id: Id, doc: DocNode) {
  const before = getRecord("syncedBlocks", id);
  if (!before) return;
  commit("Edit synced block", [{ table: "syncedBlocks", before, after: { ...before, doc, content: docToText(doc), updatedAt: Date.now() } }], { undoable: false });
}

/** Pages whose documents reference a synced block. */
export function syncedBlockUsage(id: Id): Page[] {
  const out: Page[] = [];
  const needle = `"blockId":"${id}"`;
  for (const p of get().tables.pages.values()) if (!p.deletedAt && p.doc && JSON.stringify(p.doc).includes(needle)) out.push(p);
  return out;
}

// ---------------------------------------------------------------------------
// Projects and milestones

const PROJECT_COLORS = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

export function createProject(input: Partial<Project> & { name: string }): Project {
  const now = Date.now();
  const brief = BUILTIN_TEMPLATES.find((t) => t.id === "project-brief")!.doc();
  const project: Project = {
    ...base(now),
    status: "active",
    priority: 0,
    color: PROJECT_COLORS[get().tables.projects.size % PROJECT_COLORS.length]!,
    startDate: null,
    targetDate: null,
    briefPageId: null,
    sortKey: now,
    ...input,
  };
  const page: Page = {
    ...base(now + 1), title: `${project.name} brief`, doc: brief, content: docToText(brief), parentId: null, pinned: false,
    sortKey: now, projectId: project.id,
  };
  project.briefPageId = page.id;
  commit("Create project", [
    { table: "projects", before: null, after: project },
    { table: "pages", before: null, after: page },
  ]);
  return project;
}

export function createMilestone(projectId: Id, name: string, targetDate: string | null = null): Milestone {
  const now = Date.now();
  const m: Milestone = { ...base(now), projectId, name, targetDate, completedAt: null, sortKey: now };
  commit("Create milestone", [{ table: "milestones", before: null, after: m }]);
  return m;
}

export interface ProjectProgress {
  total: number;
  done: number;
  ratio: number;
}

/** Progress = completed / (all − cancelled) of the project's top-level and sub tasks. */
export function projectProgress(projectId: Id, milestoneId?: Id): ProjectProgress {
  let total = 0;
  let done = 0;
  for (const t of get().tables.tasks.values()) {
    if (t.deletedAt || t.projectId !== projectId || t.status === "cancelled") continue;
    if (milestoneId && t.milestoneId !== milestoneId) continue;
    total++;
    if (t.status === "done") done++;
  }
  return { total, done, ratio: total ? done / total : 0 };
}

// ---------------------------------------------------------------------------
// Calendar events

export function createEvent(input: Partial<CalendarEvent> & { title: string; start: number; end: number }): CalendarEvent {
  const now = Date.now();
  const ev: CalendarEvent = {
    ...base(now),
    notes: "",
    allDay: false,
    date: null,
    endDate: null,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    recurrence: null,
    taskId: null,
    color: null,
    ...input,
  };
  commit(input.taskId ? "Schedule task" : "Create event", [{ table: "events", before: null, after: ev }]);
  return ev;
}

// ---------------------------------------------------------------------------
// Time tracking

export function runningEntry(): TimeEntry | undefined {
  for (const e of get().tables.timeEntries.values()) if (!e.deletedAt && e.end === null) return e;
  return undefined;
}

/** Starts a timer; a running one is stopped in the same undo step. */
export function startTimer(opts: { taskId?: Id | null; projectId?: Id | null; note?: string; habitId?: Id | null; goalId?: Id | null; skillId?: Id | null; learningId?: Id | null } = {}): TimeEntry {
  const now = Date.now();
  const changes: Change[] = [];
  const running = runningEntry();
  if (running) changes.push({ table: "timeEntries", before: running, after: { ...running, end: now, updatedAt: now } });
  const task = opts.taskId ? getRecord("tasks", opts.taskId) : undefined;
  const entry: TimeEntry = {
    ...base(now), start: now, end: null, note: opts.note ?? "", taskId: opts.taskId ?? null, projectId: opts.projectId ?? task?.projectId ?? null,
    ...(opts.habitId ? { habitId: opts.habitId } : {}), ...(opts.goalId ? { goalId: opts.goalId } : {}),
    ...(opts.skillId ?? task?.skillId ? { skillId: opts.skillId ?? task?.skillId } : {}), ...(opts.learningId ? { learningId: opts.learningId } : {}),
  };
  changes.push({ table: "timeEntries", before: null, after: entry });
  commit("Start timer", changes);
  return entry;
}

/** Stops the running timer. Timers for a duration habit add their minutes to that day's log. */
export function stopTimer(at = Date.now(), opts: { undoable?: boolean; label?: string } = {}) {
  const running = runningEntry();
  if (!running) return;
  const changes: Change[] = [{ table: "timeEntries", before: running, after: { ...running, end: at, updatedAt: Date.now() } }];
  const habit = running.habitId ? getRecord("habits", running.habitId) : undefined;
  const minutes = Math.round((at - running.start) / 60_000);
  if (habit && !habit.deletedAt && minutes > 0) {
    const date = toLocalDateTs(running.start);
    const log = habitLogIndex().get(habit.id)?.get(date);
    changes.push(habitLogChange(habit.id, date, (log?.value ?? 0) + minutes, log));
  }
  commit(opts.label ?? "Stop timer", changes, { undoable: opts.undoable });
}

export function trackedMs(filter: (e: TimeEntry) => boolean, now = Date.now()): number {
  let ms = 0;
  for (const e of get().tables.timeEntries.values()) if (!e.deletedAt && filter(e)) ms += (e.end ?? now) - e.start;
  return ms;
}

// ---------------------------------------------------------------------------
// Home layout

export async function setHomeLayout(preset: string, widgets: HomeWidget[]) {
  const id = get().activeWorkspaceId;
  if (id) await updateWorkspace(id, { home: { preset, widgets } });
}

// ---------------------------------------------------------------------------
// Derived indexes (cached per table version)

let subtaskCache: { version: number; map: Map<Id, { total: number; done: number }> } | null = null;

/** parentId → subtask counts. Rebuilt at most once per change to the tasks table. */
export function subtaskStats(): Map<Id, { total: number; done: number }> {
  const { versions, tables } = get();
  if (subtaskCache?.version === versions.tasks) return subtaskCache.map;
  const map = new Map<Id, { total: number; done: number }>();
  for (const t of tables.tasks.values()) {
    if (!t.parentId || t.deletedAt) continue;
    const s = map.get(t.parentId) ?? { total: 0, done: 0 };
    s.total++;
    if (t.status === "done" || t.status === "cancelled") s.done++;
    map.set(t.parentId, s);
  }
  subtaskCache = { version: versions.tasks, map };
  return map;
}

// ---------------------------------------------------------------------------
// Recurring events: edit or delete one occurrence, this-and-following, or all

export type OccurrenceScope = "this" | "following" | "all";

/**
 * Applies a change to one occurrence of a recurring event.
 * - this: the date is excluded from the series and a standalone copy carries the change
 * - following: the series ends the day before; a new series starts from this date with the change
 * - all: the series itself is patched (time changes shift every occurrence)
 */
export function editOccurrence(ev: CalendarEvent, date: LocalDateStr, patch: Partial<CalendarEvent>, scope: OccurrenceScope, occurrenceStart: number) {
  const now = Date.now();
  if (!ev.recurrence || scope === "all") {
    patchRecord("events", ev.id, patch, "Edit event");
    return;
  }
  const duration = ev.end - ev.start;
  const base: CalendarEvent = {
    ...ev,
    id: newId(now),
    createdAt: now,
    updatedAt: now,
    start: occurrenceStart,
    end: occurrenceStart + duration,
    date: ev.allDay ? date : null,
    endDate: ev.allDay ? addDays(date, Math.round(((ev.endDate ? parseLocalDate(ev.endDate).getTime() : 0) - (ev.date ? parseLocalDate(ev.date).getTime() : 0)) / 86_400_000)) : null,
    externalUid: null,
    exdates: [],
  };
  if (scope === "this") {
    const single: CalendarEvent = { ...base, recurrence: null, seriesId: ev.id, originalDate: date, ...patch };
    commit("Edit occurrence", [
      { table: "events", before: ev, after: { ...ev, exdates: [...(ev.exdates ?? []), date], updatedAt: now } },
      { table: "events", before: null, after: single },
    ]);
  } else {
    const series: CalendarEvent = { ...base, recurrence: { ...ev.recurrence, count: null }, seriesId: null, originalDate: null, ...patch };
    commit("Edit following occurrences", [
      { table: "events", before: ev, after: { ...ev, recurrence: { ...ev.recurrence, until: addDays(date, -1), count: null }, updatedAt: now } },
      { table: "events", before: null, after: series },
    ]);
  }
}

export function deleteOccurrence(ev: CalendarEvent, date: LocalDateStr, scope: OccurrenceScope) {
  const now = Date.now();
  if (!ev.recurrence || scope === "all") {
    softDelete("events", [ev.id], "Delete event");
    return;
  }
  const after: CalendarEvent =
    scope === "this"
      ? { ...ev, exdates: [...(ev.exdates ?? []), date], updatedAt: now }
      : { ...ev, recurrence: { ...ev.recurrence, until: addDays(date, -1), count: null }, updatedAt: now };
  commit(scope === "this" ? "Delete occurrence" : "Delete following occurrences", [{ table: "events", before: ev, after }]);
}

type LocalDateStr = string;

// ---------------------------------------------------------------------------
// Overlay calendars: ICS import/export and read-only subscriptions

const CAL_COLORS = ["#2fa57a", "#d9822b", "#c2569b", "#3497b8", "#7a68e0", "#c9a227"];

function eventsFromIcs(parsed: IcsParseResult, workspaceId: Id, calendarId: Id | null, now: number): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const masters = new Map<string, CalendarEvent>();
  for (const p of parsed.events) {
    const ev: CalendarEvent = {
      id: newId(now), workspaceId, createdAt: now, updatedAt: now, deletedAt: null,
      title: p.title, notes: p.notes, allDay: p.allDay, start: p.start, end: p.end, date: p.date, endDate: p.endDate, tz: p.tz,
      recurrence: p.recurrence, taskId: null, color: null, calendarId, externalUid: p.overrides ? `${p.uid}#${p.overrides.date}` : p.uid,
      exdates: [...p.exdates], seriesId: null, originalDate: p.overrides?.date ?? null,
    };
    if (!p.overrides) masters.set(p.uid, ev);
    out.push(ev);
  }
  // Overridden occurrences replace their date in the master series.
  for (const p of parsed.events) {
    if (!p.overrides) continue;
    const m = masters.get(p.overrides.uid);
    if (m) m.exdates = [...(m.exdates ?? []), p.overrides.date];
    const o = out.find((e) => e.externalUid === `${p.uid}#${p.overrides!.date}`);
    if (o && m) o.seriesId = m.id;
  }
  return out;
}

/** Imports an .ics file into your own calendar (editable copies). */
export function importIcs(text: string): { imported: number; warnings: string[] } {
  const parsed = parseIcs(text);
  const evs = eventsFromIcs(parsed, wsId(), null, Date.now());
  commit("Import calendar", evs.map((e) => ({ table: "events" as const, before: null, after: e })));
  return { imported: evs.length, warnings: parsed.warnings };
}

export function exportCalendarIcs(): string {
  const ws = get().workspaces.find((w) => w.id === get().activeWorkspaceId);
  return exportIcs([...get().tables.events.values()].filter((e) => !e.calendarId && !e.deletedAt), ws?.name ?? "Base");
}

export function addSubscription(url: string, name?: string, overrides: Partial<ExternalCalendar> = {}): ExternalCalendar {
  const now = Date.now();
  const cal: ExternalCalendar = {
    ...base(now), name: name?.trim() || hostOfUrl(url), color: CAL_COLORS[get().tables.calendars.size % CAL_COLORS.length]!,
    url: url.replace(/^webcal:/i, "https:"), visible: true, lastSyncedAt: null, lastError: null,
    ...overrides,
  };
  commit("Subscribe to calendar", [{ table: "calendars", before: null, after: cal }]);
  return cal;
}

function hostOfUrl(u: string) {
  try {
    return new URL(u.replace(/^webcal:/i, "https:")).hostname.replace(/^www\./, "");
  } catch {
    return "Calendar";
  }
}

/**
 * Re-fetches a subscription and replaces its events (matched by UID, so ids stay
 * stable for unchanged events). Subscribed events are read-only and not undoable.
 */
export async function refreshCalendar(id: Id, fetcher: (url: string) => Promise<string>): Promise<{ count: number; warnings: string[] }> {
  const cal = getRecord("calendars", id);
  if (!cal?.url) return { count: 0, warnings: [] };
  const now = Date.now();
  try {
    const text = await fetcher(cal.url);
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("Not an iCalendar feed");
    const parsed = parseIcs(text);
    const fresh = eventsFromIcs(parsed, cal.workspaceId, id, now);
    const existing = new Map<string, CalendarEvent>();
    for (const e of get().tables.events.values()) if (e.calendarId === id && e.externalUid) existing.set(e.externalUid, e);
    const changes: Change[] = [];
    const idMap = new Map<Id, Id>();
    for (const f of fresh) {
      const old = existing.get(f.externalUid!);
      if (old) {
        idMap.set(f.id, old.id);
        existing.delete(f.externalUid!);
      }
    }
    for (const f of fresh) {
      const old = f.externalUid ? get().tables.events.get(idMap.get(f.id) ?? "") : undefined;
      const rec: CalendarEvent = { ...f, id: idMap.get(f.id) ?? f.id, seriesId: f.seriesId ? (idMap.get(f.seriesId) ?? f.seriesId) : null, createdAt: old?.createdAt ?? now };
      changes.push({ table: "events", before: old ?? null, after: rec });
    }
    for (const gone of existing.values()) changes.push({ table: "events", before: gone, after: null });
    changes.push({ table: "calendars", before: cal, after: { ...cal, lastSyncedAt: now, lastError: null, name: cal.name || parsed.name || cal.name, updatedAt: now } });
    commit("Refresh calendar", changes, { undoable: false });
    return { count: fresh.length, warnings: parsed.warnings };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    commit("Refresh calendar", [{ table: "calendars", before: cal, after: { ...cal, lastError: message, updatedAt: now } }], { undoable: false });
    throw err;
  }
}

export function removeSubscription(id: Id) {
  const cal = getRecord("calendars", id);
  if (!cal) return;
  const changes: Change[] = [{ table: "calendars", before: cal, after: null }];
  for (const e of get().tables.events.values()) if (e.calendarId === id) changes.push({ table: "events", before: e, after: null });
  commit("Remove calendar", changes, { undoable: false });
}

// ---------------------------------------------------------------------------
// Areas

const AREA_COLORS = ["#7a68e0", "#2fa57a", "#d9822b", "#3497b8", "#c2569b", "#c9a227"];

export function createArea(name: string, parentId: Id | null = null): Area {
  const now = Date.now();
  const area: Area = { ...base(now), name: name.trim() || "Untitled area", color: AREA_COLORS[get().tables.areas.size % AREA_COLORS.length]!, parentId, sortKey: now };
  commit("Create area", [{ table: "areas", before: null, after: area }]);
  return area;
}

// ---------------------------------------------------------------------------
// Task dependencies ("A blocks B" = relation blocks: from A to B)

export function addBlocker(taskId: Id, blockerId: Id) {
  if (taskId === blockerId) return;
  // Refuse cycles: the blocker must not (transitively) depend on this task.
  const seen = new Set<Id>();
  const stack = [blockerId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === taskId) throw new Error("That would create a circular dependency");
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const r of get().tables.relations.values()) if (r.kind === "blocks" && !r.deletedAt && r.toId === cur) stack.push(r.fromId);
  }
  for (const r of get().tables.relations.values()) if (r.kind === "blocks" && !r.deletedAt && r.fromId === blockerId && r.toId === taskId) return;
  const now = Date.now();
  const rel: Relation = { ...base(now), kind: "blocks", fromType: "task", fromId: blockerId, toType: "task", toId: taskId };
  commit("Add dependency", [{ table: "relations", before: null, after: rel }]);
}

export function removeBlocker(taskId: Id, blockerId: Id) {
  const changes: Change[] = [];
  for (const r of get().tables.relations.values()) {
    if (r.kind === "blocks" && r.fromId === blockerId && r.toId === taskId && !r.deletedAt) changes.push({ table: "relations", before: r, after: null });
  }
  commit("Remove dependency", changes);
}

let depCache: { rv: number; tv: number; blockedBy: Map<Id, Id[]>; blocking: Map<Id, Id[]> } | null = null;

/** taskId → open tasks blocking it, and taskId → tasks it blocks. Cached per version. */
export function dependencyIndex() {
  const { versions, tables } = get();
  if (depCache && depCache.rv === versions.relations && depCache.tv === versions.tasks) return depCache;
  const blockedBy = new Map<Id, Id[]>();
  const blocking = new Map<Id, Id[]>();
  for (const r of tables.relations.values()) {
    if (r.kind !== "blocks" || r.deletedAt) continue;
    const blocker = tables.tasks.get(r.fromId);
    const blocked = tables.tasks.get(r.toId);
    if (!blocker || !blocked || blocker.deletedAt || blocked.deletedAt) continue;
    (blocking.get(r.fromId) ?? blocking.set(r.fromId, []).get(r.fromId)!).push(r.toId);
    if (blocker.status !== "done" && blocker.status !== "cancelled") (blockedBy.get(r.toId) ?? blockedBy.set(r.toId, []).get(r.toId)!).push(r.fromId);
  }
  depCache = { rv: versions.relations, tv: versions.tasks, blockedBy, blocking };
  return depCache;
}

// ---------------------------------------------------------------------------
// Focus sessions

/** A timer with a planned length; it stops itself (see TimerBadge) and logs the time. */
export function startFocus(minutes: number, taskId?: Id | null) {
  const entry = startTimer({ taskId: taskId ?? null, note: "Focus" });
  patchRecord("timeEntries", entry.id, { plannedMin: minutes }, "Start focus", { undoable: false });
  return entry;
}

// ---------------------------------------------------------------------------
// Portfolio across workspaces (read-only)

export interface PortfolioEntry {
  workspace: Workspace;
  projects: Project[];
  milestones: Milestone[];
  areas: Area[];
  progress: Map<Id, ProjectProgress>;
}

/** Projects of every workspace. The active one comes from memory; others are read from storage. */
export async function loadPortfolio(): Promise<PortfolioEntry[]> {
  const a = adapter;
  if (!a) return [];
  await flushWrites();
  const { workspaces, activeWorkspaceId, tables } = get();
  const out: PortfolioEntry[] = [];
  for (const ws of workspaces) {
    const live = ws.id === activeWorkspaceId;
    const [projects, milestones, areas, tasks] = live
      ? [[...tables.projects.values()], [...tables.milestones.values()], [...tables.areas.values()], [...tables.tasks.values()]]
      : await Promise.all([a.list("projects", ws.id), a.list("milestones", ws.id), a.list("areas", ws.id), a.list("tasks", ws.id)]);
    const progress = new Map<Id, ProjectProgress>();
    for (const t of tasks) {
      if (t.deletedAt || !t.projectId || t.status === "cancelled") continue;
      const p = progress.get(t.projectId) ?? { total: 0, done: 0, ratio: 0 };
      p.total++;
      if (t.status === "done") p.done++;
      p.ratio = p.done / p.total;
      progress.set(t.projectId, p);
    }
    out.push({
      workspace: ws,
      projects: projects.filter((p) => !p.deletedAt),
      milestones: milestones.filter((m) => !m.deletedAt),
      areas: areas.filter((x) => !x.deletedAt),
      progress,
    });
  }
  return out;
}

// ===========================================================================
// Phase 4: goals, habits, routines, journal, reviews

const toLocalDateTs = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const GOAL_COLORS = ["#7a68e0", "#2fa57a", "#d9822b", "#3497b8", "#c2569b", "#c9a227", "#5e7cf0", "#d4504a"];

// ---- Goals -----------------------------------------------------------------

export function createGoal(input: Partial<Goal> & { name: string }): Goal {
  const now = Date.now();
  const parent = input.parentId ? getRecord("goals", input.parentId) : undefined;
  const goal: Goal = {
    ...base(now),
    level: "year",
    status: "active",
    parentId: null,
    category: parent?.category ?? "",
    color: parent?.color ?? GOAL_COLORS[get().tables.goals.size % GOAL_COLORS.length]!,
    metric: null,
    keyResults: [],
    startDate: null,
    targetDate: null,
    motivation: "",
    pathways: "",
    notes: "",
    checkIns: [],
    archivedAt: null,
    sortKey: now,
    ...input,
    name: input.name.trim() || "Untitled goal",
  };
  commit("Create goal", [{ table: "goals", before: null, after: goal }]);
  return goal;
}

/** Records progress. A value updates the metric; the check-in keeps the history. */
export function checkInGoal(id: Id, value: number | null, note: string) {
  const g = getRecord("goals", id);
  if (!g) return;
  const now = Date.now();
  const metric = g.metric && value !== null ? { ...g.metric, current: value } : g.metric;
  patchRecord("goals", id, { metric, checkIns: [...g.checkIns, { at: now, value, note: note.trim() }] }, "Check in on goal");
}

/** Soft-deletes a goal. Its sub-goals move up a level; linked projects and habits are unlinked. One undo step. */
export function deleteGoal(id: Id) {
  const g = getRecord("goals", id);
  if (!g) return;
  const now = Date.now();
  const { tables } = get();
  const changes: Change[] = [{ table: "goals", before: g, after: { ...g, deletedAt: now, updatedAt: now } }];
  for (const c of tables.goals.values()) if (c.parentId === id && !c.deletedAt) changes.push({ table: "goals", before: c, after: { ...c, parentId: g.parentId, updatedAt: now } });
  for (const p of tables.projects.values()) if (p.goalId === id) changes.push({ table: "projects", before: p, after: { ...p, goalId: null, updatedAt: now } });
  for (const h of tables.habits.values()) if (h.goalId === id) changes.push({ table: "habits", before: h, after: { ...h, goalId: null, updatedAt: now } });
  commit("Delete goal", changes);
}

let goalCache: { gv: number; pv: number; tv: number; childrenOf: Map<Id, Goal[]>; progress: Map<Id, number | null> } | null = null;

/** Children per goal and progress per goal, rebuilt once per change to goals, projects or tasks. */
export function goalIndex() {
  const { versions, tables } = get();
  if (goalCache && goalCache.gv === versions.goals && goalCache.pv === versions.projects && goalCache.tv === versions.tasks) return goalCache;
  const childrenOf = new Map<Id, Goal[]>();
  for (const g of tables.goals.values()) {
    if (g.deletedAt || !g.parentId) continue;
    (childrenOf.get(g.parentId) ?? childrenOf.set(g.parentId, []).get(g.parentId)!).push(g);
  }
  for (const list of childrenOf.values()) list.sort((a, b) => a.sortKey - b.sortKey);
  // One pass over tasks for every project's progress.
  const counts = new Map<Id, { total: number; done: number }>();
  for (const t of tables.tasks.values()) {
    if (t.deletedAt || !t.projectId || t.status === "cancelled") continue;
    const c = counts.get(t.projectId) ?? counts.set(t.projectId, { total: 0, done: 0 }).get(t.projectId)!;
    c.total++;
    if (t.status === "done") c.done++;
  }
  const projectsOf = new Map<Id, number[]>();
  for (const p of tables.projects.values()) {
    if (p.deletedAt || !p.goalId || p.status === "cancelled") continue;
    const c = counts.get(p.id);
    const ratio = p.status === "completed" ? 1 : c?.total ? c.done / c.total : 0;
    (projectsOf.get(p.goalId) ?? projectsOf.set(p.goalId, []).get(p.goalId)!).push(ratio);
  }
  const ctx: GoalContext = { goals: tables.goals, childrenOf, projectRatios: (gid) => projectsOf.get(gid) ?? [] };
  const progress = new Map<Id, number | null>();
  for (const g of tables.goals.values()) if (!g.deletedAt) progress.set(g.id, goalProgress(g.id, ctx));
  goalCache = { gv: versions.goals, pv: versions.projects, tv: versions.tasks, childrenOf, progress };
  return goalCache;
}

// ---- Habits ----------------------------------------------------------------

const HABIT_COLORS = ["#2fa57a", "#5e7cf0", "#d9822b", "#c2569b", "#3497b8", "#7a68e0", "#c9a227", "#d4504a"];

export function createHabit(input: Partial<Habit> & { name: string }): Habit {
  const now = Date.now();
  const habit: Habit = {
    ...base(now),
    notes: "",
    kind: "boolean",
    target: 1,
    unit: "",
    schedule: { type: "daily" },
    restDays: 0,
    category: "",
    color: HABIT_COLORS[get().tables.habits.size % HABIT_COLORS.length]!,
    goalId: null,
    reminderTime: null,
    pausedAt: null,
    archivedAt: null,
    sortKey: now,
    ...input,
    name: input.name.trim() || "Untitled habit",
  };
  commit("Create habit", [{ table: "habits", before: null, after: habit }]);
  return habit;
}

let logCache: { v: number; map: Map<Id, Map<string, HabitLog>> } | null = null;

/** habitId → date → log. Rebuilt once per change to the logs table. */
export function habitLogIndex(): Map<Id, Map<string, HabitLog>> {
  const { versions, tables } = get();
  if (logCache?.v === versions.habitLogs) return logCache.map;
  const map = new Map<Id, Map<string, HabitLog>>();
  for (const l of tables.habitLogs.values()) {
    if (l.deletedAt) continue;
    (map.get(l.habitId) ?? map.set(l.habitId, new Map()).get(l.habitId)!).set(l.date, l);
  }
  logCache = { v: versions.habitLogs, map };
  return map;
}

function habitLogChange(habitId: Id, date: string, value: number, existing?: HabitLog): Change {
  const now = Date.now();
  if (existing) return { table: "habitLogs", before: existing, after: value > 0 || existing.note ? { ...existing, value: Math.max(0, value), updatedAt: now } : null };
  return { table: "habitLogs", before: null, after: { ...base(now), habitId, date, value, note: "" } };
}

/** Sets a habit's value for a day. 0 removes the log. */
export function setHabitValue(habitId: Id, date: string, value: number) {
  const existing = habitLogIndex().get(habitId)?.get(date);
  if (!existing && value <= 0) return;
  if (existing && existing.value === value) return;
  commit(value > 0 ? "Log habit" : "Clear habit", [habitLogChange(habitId, date, Math.max(0, value), existing)]);
}

/** One tap: toggle (boolean), +1 (count) or full target (duration); tapping a met day clears it. */
export function tapHabit(habitId: Id, date: string) {
  const h = getRecord("habits", habitId);
  if (!h) return;
  const cur = habitLogIndex().get(habitId)?.get(date)?.value ?? 0;
  setHabitValue(habitId, date, nextTapValue(h, cur));
}

export function setHabitNote(habitId: Id, date: string, note: string) {
  const existing = habitLogIndex().get(habitId)?.get(date);
  if (existing) patchRecord("habitLogs", existing.id, { note }, "Habit note", { undoable: false });
  else {
    const now = Date.now();
    // A note on its own doesn't count as done (value 0 rows are kept only when they carry a note).
    commit("Habit note", [{ table: "habitLogs", before: null, after: { ...base(now), habitId, date, value: 0, note } }], { undoable: false });
  }
}

let statsCache: { hv: number; lv: number; day: string; map: Map<Id, HabitStats> } | null = null;

/** Stats per habit for today, cached per change to habits or logs. */
export function habitStatsIndex(): Map<Id, HabitStats> {
  const { versions, tables } = get();
  const day = today();
  if (statsCache && statsCache.hv === versions.habits && statsCache.lv === versions.habitLogs && statsCache.day === day) return statsCache.map;
  const logs = habitLogIndex();
  const map = new Map<Id, HabitStats>();
  for (const h of tables.habits.values()) {
    if (h.deletedAt) continue;
    const byDate = new Map<string, number>();
    for (const [d, l] of logs.get(h.id) ?? []) byDate.set(d, l.value);
    map.set(h.id, habitStats(h, byDate, day));
  }
  statsCache = { hv: versions.habits, lv: versions.habitLogs, day, map };
  return map;
}

// ---- Routines --------------------------------------------------------------

export function createRoutine(input: Partial<Routine> & { name: string }): Routine {
  const now = Date.now();
  const r: Routine = {
    ...base(now),
    notes: "",
    timeOfDay: "anytime",
    steps: [],
    completions: [],
    color: HABIT_COLORS[(get().tables.routines.size + 3) % HABIT_COLORS.length]!,
    sortKey: now,
    ...input,
    name: input.name.trim() || "Untitled routine",
  };
  commit("Create routine", [{ table: "routines", before: null, after: r }]);
  return r;
}

/** Finishes a run: logs the habits of completed steps and records the day. One undo step. */
export function completeRoutine(routineId: Id, doneStepIds: Id[], date = today()) {
  const r = getRecord("routines", routineId);
  if (!r) return;
  const now = Date.now();
  const changes: Change[] = [];
  const logs = habitLogIndex();
  for (const st of r.steps) {
    if (!st.habitId || !doneStepIds.includes(st.id)) continue;
    const h = getRecord("habits", st.habitId);
    if (!h || h.deletedAt) continue;
    const existing = logs.get(h.id)?.get(date);
    const value = h.kind === "duration" ? (existing?.value ?? 0) + (st.minutes ?? h.target) : Math.max(existing?.value ?? 0, h.kind === "boolean" ? 1 : h.target);
    changes.push(habitLogChange(h.id, date, value, existing));
  }
  if (!r.completions.includes(date)) changes.push({ table: "routines", before: r, after: { ...r, completions: [...r.completions, date].sort(), updatedAt: now } });
  commit("Complete routine", changes);
}

// ---- Journal and reviews -----------------------------------------------------

export function findJournalEntry(kind: JournalKind, date: string): Page | undefined {
  const { from } = periodOf(kind, date);
  for (const p of get().tables.pages.values()) if (!p.deletedAt && p.journalKind === kind && p.journalDate === from) return p;
  return undefined;
}

/**
 * New journal entry (a page). Reviews are one per period: asking for the same
 * week twice returns the existing review.
 */
export function createJournalEntry(kind: JournalKind, date = today(), opts: { prompt?: string; private?: boolean } = {}): Page {
  if (isReview(kind)) {
    const existing = findJournalEntry(kind, date);
    if (existing) return existing;
  }
  const doc = journalTemplate(kind, opts.prompt);
  const journalDate = isReview(kind) ? periodOf(kind, date).from : date;
  const title = isReview(kind) ? `${kindLabel(kind)}: ${periodLabel(kind, date)}` : kind === "entry" ? "" : kindLabel(kind);
  return createPage({
    title, doc, content: docToText(doc), journalKind: kind, journalDate, private: opts.private ?? false,
    sortKey: -parseLocalDate(journalDate).getTime(),
  });
}

/** Activity for a period, computed from existing records. */
export function reviewSummary(from: string, to: string): ReviewSummary {
  const { tables } = get();
  const gi = goalIndex();
  const summary = buildReview(
    {
      tasks: tables.tasks.values(), projects: tables.projects.values(), milestones: tables.milestones.values(),
      habits: tables.habits.values(), habitLogs: tables.habitLogs.values(), timeEntries: tables.timeEntries.values(),
      goals: tables.goals.values(), pages: tables.pages.values(),
      projectRatio: (id) => projectProgress(id).ratio,
      goalRatio: (id) => gi.progress.get(id) ?? null,
    },
    from, to, today(),
  );
  return { ...summary, ...phase6Review(from, to) };
}

/** Learning, money and people activity for a review period. */
function phase6Review(from: string, to: string): Pick<ReviewSummary, "learning" | "money" | "people"> {
  const { tables } = get();
  const t0 = parseLocalDate(from).getTime();
  const t1 = parseLocalDate(addDays(to, 1)).getTime();
  const now = Date.now();
  let studyMs = 0;
  for (const e of tables.timeEntries.values()) {
    if (e.deletedAt || !(e.skillId || e.learningId || (e.taskId && tables.tasks.get(e.taskId)?.skillId))) continue;
    studyMs += Math.max(0, Math.min(e.end ?? now, t1) - Math.max(e.start, t0));
  }
  const finished = [...tables.learningItems.values()].filter((i) => !i.deletedAt && i.finishedAt && i.finishedAt >= from && i.finishedAt <= to).map((i) => i.title);
  const fx = financeSettings();
  let income = 0, spending = 0, any = false;
  for (const tx of financeIndex().all) {
    if (tx.date < from || tx.date > to || tx.transferId || tx.category === TRANSFER) continue;
    const v = convertMoney(tx.amount, tx.currency, fx.baseCurrency, fx);
    if (v === null) continue;
    any = true;
    if (v >= 0) income += v;
    else spending -= v;
  }
  const names = new Set<string>();
  let interactions = 0;
  for (const i of tables.interactions.values()) {
    if (i.deletedAt || i.date < from || i.date > to) continue;
    interactions++;
    for (const pid of i.personIds) {
      const p = tables.people.get(pid);
      if (p && !p.deletedAt) names.add(p.name);
    }
  }
  return {
    learning: { studyMs, finished },
    money: any ? { income, spending, currency: fx.baseCurrency, formatted: { income: formatMoney(income, fx.baseCurrency), spending: formatMoney(spending, fx.baseCurrency) } } : null,
    people: { interactions, names: [...names] },
  };
}

/** Hidden from search, the palette, recents and Home. */
export const isPrivatePage = (p: Page | undefined) => !!p?.private;

// ---- Databases ---------------------------------------------------------------

const COLLECTION_COLORS = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

export function createCollection(input: Partial<Collection> & { name: string }, opts: { label?: string } = {}): Collection {
  const now = Date.now();
  const id = input.id ?? newId(now);
  const properties = input.properties ?? [newProperty("title", "Name")];
  const draft = { id, properties } as Collection;
  const c: Collection = {
    ...base(now),
    id,
    icon: null,
    color: COLLECTION_COLORS[get().tables.collections.size % COLLECTION_COLORS.length]!,
    description: "",
    templates: [],
    layout: { order: [], hidden: [] },
    sortKey: now,
    archivedAt: null,
    ...input,
    properties,
    views: input.views ?? [{ ...newView("table", draft, "All"), visible: properties.filter((p) => p.type !== "title").map((p) => p.id) }],
    name: input.name.trim() || "Untitled database",
  };
  commit(opts.label ?? "Create database", [{ table: "collections", before: null, after: c }]);
  return c;
}

export function updateCollection(id: Id, patch: Partial<Collection> | ((c: Collection) => Partial<Collection>), label = "Edit database", opts?: { undoable?: boolean }) {
  const c = getRecord("collections", id);
  if (!c) return;
  patchRecord("collections", id, typeof patch === "function" ? patch(c) : patch, label, opts);
}

export function updateView(collectionId: Id, viewId: Id, patch: Partial<ViewDef>, label = "Edit view") {
  updateCollection(collectionId, (c) => ({ views: c.views.map((v) => (v.id === viewId ? { ...v, ...patch } : v)) }), label);
}

/**
 * Adds a property. A relation to another collection is two-way by default: the
 * target gets a reverse property and both sides stay in sync.
 */
export function addProperty(collectionId: Id, prop: PropertyDef, opts: { twoWay?: boolean; viewId?: Id } = {}): PropertyDef {
  const c = getRecord("collections", collectionId);
  if (!c) return prop;
  const now = Date.now();
  const changes: Change[] = [];
  let p = prop;
  const target = p.relation?.target;
  let reverse: PropertyDef | null = null;
  if (p.type === "relation" && target && !isBuiltin(target) && opts.twoWay !== false) {
    reverse = newProperty("relation", target === collectionId ? (p.name === "Parent" ? "Sub-items" : `${p.name} (reverse)`) : c.name, { relation: { target: collectionId, reversePropId: p.id } });
    p = { ...p, relation: { ...p.relation!, reversePropId: reverse.id } };
  }
  const showIn = (v: ViewDef) => (opts.viewId ? v.id === opts.viewId : v.type === "table") ? { ...v, visible: [...v.visible, p.id] } : v;
  const props = [...c.properties, p];
  if (reverse && target === collectionId) props.push(reverse);
  changes.push({ table: "collections", before: c, after: { ...c, properties: props, views: c.views.map(showIn), updatedAt: now } });
  if (reverse && target !== collectionId) {
    const t = getRecord("collections", target!);
    // The other side shows the link in its tables too.
    const showReverse = (v: ViewDef) => (v.type === "table" && opts.viewId !== "none" ? { ...v, visible: [...v.visible, reverse!.id] } : v);
    if (t) changes.push({ table: "collections", before: t, after: { ...t, properties: [...t.properties, reverse], views: t.views.map(showReverse), updatedAt: now } });
  }
  commit("Add property", changes);
  return p;
}

/** Edits a property. Changing its type converts stored values in the same undo step. */
export function updateProperty(collectionId: Id, propId: Id, patch: Partial<PropertyDef>, label = "Edit property") {
  const c = getRecord("collections", collectionId);
  const old = c?.properties.find((p) => p.id === propId);
  if (!c || !old) return;
  const now = Date.now();
  let next: PropertyDef = { ...old, ...patch, id: propId };
  if (patch.type && patch.type !== old.type) {
    const fresh = newProperty(patch.type, next.name);
    next = { ...fresh, ...patch, id: propId, name: next.name, options: patch.options ?? (old.options && fresh.options ? old.options.map((o) => ({ ...o, group: patch.type === "status" ? o.group ?? "todo" : undefined })) : fresh.options) };
  }
  const changes: Change[] = [];
  let optionsOut = next.options;
  if (patch.type && patch.type !== old.type) {
    const ctx = dbContext();
    for (const r of recordsOf(collectionId)) {
      if (!(propId in r.values)) continue;
      const conv = convertValue(old, { ...next, options: optionsOut }, r.values[propId], ctx);
      if (conv.options) optionsOut = conv.options;
      const values = { ...r.values };
      if (conv.value === undefined || conv.value === null) delete values[propId];
      else values[propId] = conv.value;
      changes.push({ table: "dbRecords", before: r, after: { ...r, values, updatedAt: r.updatedAt } });
    }
    next = { ...next, options: optionsOut };
    // Dropping a two-way relation unlinks the partner property.
    if (old.type === "relation" && old.relation?.reversePropId) unlinkReverse(old, collectionId, changes, now);
  }
  changes.unshift({ table: "collections", before: c, after: { ...c, properties: c.properties.map((p) => (p.id === propId ? next : p)), updatedAt: now } });
  commit(label, changes);
}

function unlinkReverse(p: PropertyDef, collectionId: Id, changes: Change[], now: number) {
  const target = p.relation?.target;
  if (!target || isBuiltin(target) || !p.relation?.reversePropId) return;
  const idx = changes.findIndex((ch) => ch.table === "collections" && ch.after?.id === target);
  const t = (idx >= 0 ? changes[idx]!.after : getRecord("collections", target)) as Collection | undefined;
  if (!t) return;
  const props = t.properties.map((x) => (x.id === p.relation!.reversePropId && x.relation ? { ...x, relation: { ...x.relation, reversePropId: null } } : x));
  if (target === collectionId) return; // same record; caller rewrites it
  if (idx >= 0) changes[idx] = { ...changes[idx]!, after: { ...t, properties: props, updatedAt: now } };
  else changes.push({ table: "collections", before: t, after: { ...t, properties: props, updatedAt: now } });
}

export function deleteProperty(collectionId: Id, propId: Id) {
  const c = getRecord("collections", collectionId);
  const p = c?.properties.find((x) => x.id === propId);
  if (!c || !p || p.type === "title") return;
  const now = Date.now();
  const changes: Change[] = [];
  const strip = (col: Collection, id: Id): Collection => ({
    ...col,
    properties: col.properties.filter((x) => x.id !== id).map((x) =>
      x.type === "rollup" && x.rollup?.relationPropId === id ? { ...x, rollup: { ...x.rollup, relationPropId: "" } } : x),
    views: col.views.map((v) => ({
      ...v,
      visible: v.visible.filter((x) => x !== id),
      filters: v.filters.filter((f) => f.propId !== id),
      sorts: v.sorts.filter((s) => s.propId !== id),
      formats: v.formats.filter((f) => f.rule.propId !== id),
      groupBy: v.groupBy === id ? null : v.groupBy,
      datePropId: v.datePropId === id ? null : v.datePropId,
      endPropId: v.endPropId === id ? null : v.endPropId,
      coverPropId: v.coverPropId === id ? null : v.coverPropId,
      parentPropId: v.parentPropId === id ? null : v.parentPropId,
    })),
    layout: { order: col.layout.order.filter((x) => x !== id), hidden: col.layout.hidden.filter((x) => x !== id) },
    updatedAt: now,
  });
  let after = strip(c, propId);
  // The reverse side of a two-way relation becomes one-way (its links stay).
  const rev = p.relation?.reversePropId;
  if (p.type === "relation" && rev) {
    const target = p.relation!.target;
    if (target === collectionId) after = { ...after, properties: after.properties.map((x) => (x.id === rev && x.relation ? { ...x, relation: { ...x.relation, reversePropId: null } } : x)) };
    else unlinkReverse(p, collectionId, changes, now);
  }
  changes.unshift({ table: "collections", before: c, after });
  commit(`Delete property “${p.name}”`, changes);
}

export function deleteCollection(id: Id) {
  const c = getRecord("collections", id);
  if (!c) return;
  patchRecord("collections", id, { deletedAt: Date.now() }, "Delete database");
}

// Records ---------------------------------------------------------------------

let recordCache: { v: number; cv: number; map: Map<Id, DbRecord[]> } | null = null;

/** Live records per collection, ordered by sortKey. Rebuilt once per change to records. */
export function collectionIndex(): Map<Id, DbRecord[]> {
  const { versions, tables } = get();
  if (recordCache && recordCache.v === versions.dbRecords && recordCache.cv === versions.collections) return recordCache.map;
  const map = new Map<Id, DbRecord[]>();
  for (const r of tables.dbRecords.values()) {
    if (r.deletedAt) continue;
    (map.get(r.collectionId) ?? map.set(r.collectionId, []).get(r.collectionId)!).push(r);
  }
  for (const list of map.values()) list.sort((a, b) => a.sortKey - b.sortKey);
  recordCache = { v: versions.dbRecords, cv: versions.collections, map };
  return map;
}

export const recordsOf = (collectionId: Id) => collectionIndex().get(collectionId) ?? [];

let ctxCache: { key: string; ctx: DbContext; res: Resolver } | null = null;

const builtinOf = (target: BuiltinTarget, id: Id): BuiltinRecord | undefined => {
  const { tables } = get();
  if (target === "tasks") {
    const t = tables.tasks.get(id);
    return t && !t.deletedAt ? { title: t.title, done: t.status === "done", status: t.status, dueDate: t.dueDate, estimateMin: t.estimateMin ?? null } : undefined;
  }
  if (target === "pages") {
    const p = tables.pages.get(id);
    return p && !p.deletedAt && !p.private ? { title: p.title || "Untitled" } : undefined;
  }
  const p = tables.projects.get(id);
  return p && !p.deletedAt ? { title: p.name, status: p.status, targetDate: p.targetDate } : undefined;
};

/**
 * Shared value resolver for every database view. It memoises computed values
 * (formulas, rollups) and is rebuilt when anything they could read changes, or
 * once a minute so `now()` stays fresh.
 */
export function dbResolver(): Resolver {
  const { versions, tables } = get();
  const key = `${versions.collections}:${versions.dbRecords}:${versions.tasks}:${versions.pages}:${versions.projects}:${Math.floor(Date.now() / 60_000)}`;
  if (ctxCache?.key === key) return ctxCache.res;
  const live = new Map<Id, Collection>();
  for (const c of tables.collections.values()) if (!c.deletedAt) live.set(c.id, c);
  const ctx: DbContext = { collections: live, records: tables.dbRecords, builtin: builtinOf, now: new Date() };
  const res = createResolver(ctx);
  ctxCache = { key, ctx, res };
  return res;
}

export const dbContext = () => dbResolver().ctx;

/** Changes that keep the reverse side of a two-way relation in sync with `next`. */
function reverseChanges(r: DbRecord, p: PropertyDef, prev: unknown, next: unknown, now: number, pending: Map<Id, DbRecord>): void {
  const rev = p.relation?.reversePropId;
  const target = p.relation?.target;
  if (!rev || !target || isBuiltin(target)) return;
  const before = new Set(Array.isArray(prev) ? (prev as Id[]) : []);
  const after = new Set(Array.isArray(next) ? (next as Id[]) : []);
  const touch = (id: Id, fn: (ids: Id[]) => Id[]) => {
    const t = pending.get(id) ?? getRecord("dbRecords", id);
    if (!t) return;
    const cur = Array.isArray(t.values[rev]) ? (t.values[rev] as Id[]) : [];
    const upd = fn(cur);
    if (upd.length === cur.length && upd.every((x, i) => x === cur[i])) return;
    pending.set(id, { ...t, values: { ...t.values, [rev]: upd }, updatedAt: now });
  };
  for (const id of after) if (!before.has(id)) touch(id, (ids) => (ids.includes(r.id) ? ids : [...ids, r.id]));
  for (const id of before) if (!after.has(id)) touch(id, (ids) => ids.filter((x) => x !== r.id));
}

/** Sets property values on one or more records in one undo step (bulk editing, board drops). */
export function setRecordValues(ids: Id[], propId: Id, value: unknown, label = "Edit record", opts?: { undoable?: boolean }) {
  const now = Date.now();
  const pending = new Map<Id, DbRecord>();
  const pageChanges: Change[] = [];
  for (const id of ids) {
    const r = pending.get(id) ?? getRecord("dbRecords", id);
    if (!r) continue;
    const c = getRecord("collections", r.collectionId);
    const p = c?.properties.find((x) => x.id === propId);
    if (!c || !p || PROPERTY_TYPES[p.type].computed) continue;
    const prev = r.values[propId];
    const values = { ...r.values };
    if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete values[propId];
    else values[propId] = value;
    const updated = { ...r, values, updatedAt: now };
    pending.set(id, updated);
    if (p.type === "relation") {
      // A one-item relation (e.g. a tree's parent) keeps the last pick only.
      reverseChanges(updated, p, prev, values[propId], now, pending);
    }
    if (p.type === "title" && r.pageId) {
      const page = getRecord("pages", r.pageId);
      if (page && page.title !== value) pageChanges.push({ table: "pages", before: page, after: { ...page, title: String(value ?? ""), updatedAt: now } });
    }
  }
  const changes: Change[] = [...pending.values()].map((after) => ({ table: "dbRecords" as const, before: getRecord("dbRecords", after.id)!, after }));
  commit(label, [...changes, ...pageChanges], opts);
}

export const setRecordValue = (id: Id, propId: Id, value: unknown, label?: string, opts?: { undoable?: boolean }) => setRecordValues([id], propId, value, label, opts);

/** Saves a property's options (select types) — e.g. after creating one from a cell. */
export function setPropertyOptions(collectionId: Id, propId: Id, options: SelectOption[]) {
  updateCollection(collectionId, (c) => ({ properties: c.properties.map((p) => (p.id === propId ? { ...p, options } : p)) }), "Edit options");
}

export function createRecord(collectionId: Id, values: RecordValues = {}, opts: { templateId?: Id | null; sortKey?: number; label?: string } = {}): DbRecord {
  const now = Date.now();
  const c = getRecord("collections", collectionId);
  const tpl = opts.templateId ? c?.templates.find((t) => t.id === opts.templateId) : undefined;
  const rec: DbRecord = { ...base(now), collectionId, values: { ...(tpl?.values ?? {}), ...values }, pageId: null, sortKey: opts.sortKey ?? now };
  const changes: Change[] = [];
  const pending = new Map<Id, DbRecord>();
  if (tpl?.doc) {
    const page: Page = { ...base(now), title: (c ? recordTitle(c, rec) : "") || "", doc: tpl.doc, content: docToText(tpl.doc), parentId: null, pinned: false, sortKey: now, recordId: rec.id };
    rec.pageId = page.id;
    changes.push({ table: "pages", before: null, after: page });
  }
  // New links on two-way relations show up on the other side too.
  for (const p of c?.properties ?? []) if (p.type === "relation" && rec.values[p.id]) reverseChanges(rec, p, [], rec.values[p.id], now, pending);
  commit(opts.label ?? "Add record", [{ table: "dbRecords", before: null, after: rec }, ...changes, ...[...pending.values()].map((a) => ({ table: "dbRecords" as const, before: getRecord("dbRecords", a.id)!, after: a }))]);
  return rec;
}

/** Soft-deletes records (restorable from the trash) and removes them from two-way relations' other side lazily: dead ids are ignored on read. */
export function deleteRecords(ids: Id[]) {
  const now = Date.now();
  const changes: Change[] = [];
  for (const id of ids) {
    const r = getRecord("dbRecords", id);
    if (r && !r.deletedAt) changes.push({ table: "dbRecords", before: r, after: { ...r, deletedAt: now, updatedAt: now } });
  }
  commit(ids.length === 1 ? "Delete record" : `Delete ${ids.length} records`, changes);
}

export function duplicateRecords(ids: Id[]): DbRecord[] {
  const now = Date.now();
  const out: DbRecord[] = [];
  const changes: Change[] = [];
  ids.forEach((id, i) => {
    const r = getRecord("dbRecords", id);
    if (!r) return;
    const c = getRecord("collections", r.collectionId);
    const tp = c && titleProp(c);
    const values = { ...r.values };
    // Two-way links aren't copied: the other side would silently gain rows.
    for (const p of c?.properties ?? []) if (p.type === "relation" && p.relation?.reversePropId) delete values[p.id];
    if (tp && typeof values[tp.id] === "string") values[tp.id] = `${values[tp.id]} (copy)`;
    const copy: DbRecord = { ...r, id: newId(now + i), values, pageId: null, createdAt: now, updatedAt: now, sortKey: r.sortKey + 0.001 * (i + 1) };
    const page = r.pageId ? getRecord("pages", r.pageId) : undefined;
    if (page?.doc) {
      const p: Page = { ...base(now), title: tp ? String(values[tp.id] ?? "") : "", doc: page.doc, content: page.content, parentId: null, pinned: false, sortKey: now, recordId: copy.id };
      copy.pageId = p.id;
      changes.push({ table: "pages", before: null, after: p });
    }
    out.push(copy);
    changes.unshift({ table: "dbRecords", before: null, after: copy });
  });
  commit(ids.length === 1 ? "Duplicate record" : `Duplicate ${ids.length} records`, changes);
  return out;
}

/** Moves a record between two neighbours in manual order. */
export function moveRecord(id: Id, before: DbRecord | undefined, after: DbRecord | undefined) {
  const sk = before && after ? (before.sortKey + after.sortKey) / 2 : before ? before.sortKey + 1 : after ? after.sortKey - 1 : Date.now();
  patchRecord("dbRecords", id, { sortKey: sk }, "Reorder records");
}

/** The record's body page, created on first use. */
export function ensureRecordPage(id: Id): Page | undefined {
  const r = getRecord("dbRecords", id);
  if (!r) return undefined;
  if (r.pageId) {
    const existing = getRecord("pages", r.pageId);
    if (existing) return existing;
  }
  const c = getRecord("collections", r.collectionId);
  const now = Date.now();
  const doc: DocNode = { type: "doc", content: [{ type: "paragraph" }] };
  const page: Page = { ...base(now), title: c ? recordTitle(c, r) : "", doc, content: "", parentId: null, pinned: false, sortKey: now, recordId: id };
  commit("Add record body", [
    { table: "pages", before: null, after: page },
    { table: "dbRecords", before: r, after: { ...r, pageId: page.id } },
  ], { undoable: false });
  return page;
}

export function saveRecordAsTemplate(recordId: Id, name: string) {
  const r = getRecord("dbRecords", recordId);
  const c = r && getRecord("collections", r.collectionId);
  if (!r || !c) return;
  const page = r.pageId ? getRecord("pages", r.pageId) : undefined;
  const values = { ...r.values };
  for (const p of c.properties) if (p.type === "relation" && p.relation?.reversePropId) delete values[p.id];
  updateCollection(c.id, { templates: [...c.templates, { id: newId(), name: name.trim() || "Template", values, doc: page?.doc ?? null }] }, "Save template");
}

/** Creates records from parsed CSV, into a new collection or an existing one. One undo step. */
export function importCsv(text: string, opts: { name?: string; collectionId?: Id } = {}): { collection: Collection; count: number } {
  const table = parseCsv(text);
  if (!table.length) throw new Error("The file has no rows");
  const existing = opts.collectionId ? getRecord("collections", opts.collectionId) : undefined;
  const plan = planCsvImport(table, existing);
  const now = Date.now();
  const changes: Change[] = [];
  let collection: Collection;
  if (existing) {
    collection = {
      ...existing,
      properties: plan.properties,
      views: existing.views.map((v) => (v.type === "table" ? { ...v, visible: [...v.visible, ...plan.created.map((p) => p.id)] } : v)),
      updatedAt: now,
    };
    changes.push({ table: "collections", before: existing, after: collection });
  } else {
    const id = newId(now);
    const draft = { id, properties: plan.properties } as Collection;
    collection = {
      ...base(now), id, name: opts.name?.trim() || "Imported", icon: null, description: "",
      color: COLLECTION_COLORS[get().tables.collections.size % COLLECTION_COLORS.length]!,
      properties: plan.properties,
      views: [{ ...newView("table", draft, "All"), visible: plan.properties.filter((p) => p.type !== "title").map((p) => p.id) }],
      templates: [], layout: { order: [], hidden: [] }, sortKey: now, archivedAt: null,
    };
    changes.push({ table: "collections", before: null, after: collection });
  }
  const ws = wsId();
  plan.rows.forEach((values, i) => {
    changes.push({ table: "dbRecords", before: null, after: { id: newId(now + i), workspaceId: ws, createdAt: now, updatedAt: now, deletedAt: null, collectionId: collection.id, values, pageId: null, sortKey: now + i } });
  });
  commit(`Import ${plan.rows.length.toLocaleString()} rows`, changes);
  return { collection, count: plan.rows.length };
}

export const isRecordPage = (p: Page | undefined) => !!p?.recordId;

// ===========================================================================
// Phase 6: generic references, people, learning, finance, resources, insights

const PALETTE = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

// ---- References (one relationship engine for every module) --------------------

export interface Ref {
  type: EntityType;
  id: Id;
}

let refCache: { v: number; map: Map<Id, Array<Ref & { relationId: Id }>> } | null = null;

/** Both directions of every `ref` relation, per entity. Rebuilt once per change to relations. */
function refIndex() {
  const { versions, tables } = get();
  if (refCache?.v === versions.relations) return refCache.map;
  const map = new Map<Id, Array<Ref & { relationId: Id }>>();
  const add = (k: Id, r: Ref & { relationId: Id }) => (map.get(k) ?? map.set(k, []).get(k)!).push(r);
  for (const r of tables.relations.values()) {
    if (r.deletedAt || r.kind !== "ref") continue;
    add(r.fromId, { type: r.toType, id: r.toId, relationId: r.id });
    add(r.toId, { type: r.fromType, id: r.fromId, relationId: r.id });
  }
  refCache = { v: versions.relations, map };
  return map;
}

export const refsOf = (id: Id): Ref[] => refIndex().get(id) ?? [];

export function linkEntities(a: Ref, b: Ref, label = "Link") {
  if (a.id === b.id || refsOf(a.id).some((r) => r.id === b.id)) return;
  const now = Date.now();
  const rel: Relation = { ...base(now), kind: "ref", fromType: a.type, fromId: a.id, toType: b.type, toId: b.id };
  commit(label, [{ table: "relations", before: null, after: rel }]);
}

export function unlinkEntities(a: Id, b: Id, label = "Unlink") {
  const r = refIndex().get(a)?.find((x) => x.id === b);
  const rel = r ? getRecord("relations", r.relationId) : undefined;
  if (rel) commit(label, [{ table: "relations", before: rel, after: null }]);
}

// ---- People and CRM ---------------------------------------------------------------

export function createPerson(input: Partial<Person> & { name: string }): Person {
  const now = Date.now();
  const p: Person = {
    ...base(now), kind: "person", orgId: null, role: "", email: "", phone: "", website: "", location: "", categories: [], notes: "",
    birthday: null, followUpDate: null, followUpNote: "", starred: false, archivedAt: null, sortKey: now,
    ...input,
    name: input.name.trim() || (input.kind === "organisation" ? "Untitled organisation" : "Unnamed"),
  };
  commit(p.kind === "organisation" ? "Add organisation" : "Add person", [{ table: "people", before: null, after: p }]);
  return p;
}

export function logInteraction(input: Partial<Interaction> & { personIds: Id[] }, opts: { clearFollowUp?: boolean } = {}): Interaction {
  const now = Date.now();
  const i: Interaction = { ...base(now), kind: "note", date: today(), summary: "", pageId: null, projectId: null, ...input };
  const changes: Change[] = [{ table: "interactions", before: null, after: i }];
  if (opts.clearFollowUp) {
    for (const pid of i.personIds) {
      const p = getRecord("people", pid);
      if (p?.followUpDate && p.followUpDate <= i.date) changes.push({ table: "people", before: p, after: { ...p, followUpDate: null, followUpNote: "", updatedAt: now } });
    }
  }
  commit(`Log ${i.kind}`, changes);
  return i;
}

/** A page for an interaction's notes, linked to everyone in it. */
export function ensureInteractionPage(id: Id): Page | undefined {
  const i = getRecord("interactions", id);
  if (!i) return undefined;
  if (i.pageId) return getRecord("pages", i.pageId);
  const now = Date.now();
  const names = i.personIds.map((pid) => getRecord("people", pid)?.name).filter(Boolean).join(", ");
  const title = `${i.kind === "meeting" ? "Meeting" : i.kind === "call" ? "Call" : "Notes"}${names ? ` with ${names}` : ""} · ${formatLongDate(parseLocalDate(i.date))}`;
  const doc: DocNode = { type: "doc", content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
    { type: "paragraph", content: i.summary ? [{ type: "text", text: i.summary }] : undefined },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Follow-ups" }] },
    { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph" }] }] },
  ] };
  const page: Page = { ...base(now), title, doc, content: docToText(doc), parentId: null, pinned: false, sortKey: now, projectId: i.projectId };
  const rels: Change[] = i.personIds.map((pid) => ({ table: "relations", before: null, after: { ...base(now), kind: "ref", fromType: "page", fromId: page.id, toType: "person", toId: pid } as Relation }));
  commit("Add meeting notes", [{ table: "pages", before: null, after: page }, { table: "interactions", before: i, after: { ...i, pageId: page.id, updatedAt: now } }, ...rels]);
  return page;
}

/** A follow-up task for a person. */
export function createFollowUpTask(personId: Id, title: string, dueDate: string | null = null): Task {
  const p = getRecord("people", personId);
  return createTask({ title: title.trim() || `Follow up with ${p?.name ?? "contact"}`, dueDate, assigneeId: personId });
}

export function deletePerson(id: Id) {
  const p = getRecord("people", id);
  if (!p) return;
  const now = Date.now();
  const changes: Change[] = [{ table: "people", before: p, after: { ...p, deletedAt: now, updatedAt: now } }];
  // Members of a deleted organisation keep existing, without the organisation.
  if (p.kind === "organisation") for (const m of get().tables.people.values()) if (m.orgId === id) changes.push({ table: "people", before: m, after: { ...m, orgId: null, updatedAt: now } });
  commit(p.kind === "organisation" ? "Delete organisation" : "Delete person", changes);
}

export function createOpportunity(input: Partial<Opportunity> & { name: string }): Opportunity {
  const now = Date.now();
  const o: Opportunity = {
    ...base(now), stage: "lead", personId: null, orgId: null, value: 0, currency: financeSettings().baseCurrency, expectedClose: null, projectId: null, notes: "", sortKey: now,
    ...input, name: input.name.trim() || "Untitled opportunity",
  };
  commit("Add opportunity", [{ table: "opportunities", before: null, after: o }]);
  return o;
}

/** Business opportunities become projects: creates the project, links it, marks the deal won. One undo step. */
export function opportunityToProject(id: Id): Project | undefined {
  const o = getRecord("opportunities", id);
  if (!o) return undefined;
  if (o.projectId && getRecord("projects", o.projectId)) return getRecord("projects", o.projectId);
  const now = Date.now();
  const project: Project = {
    ...base(now), name: o.name, status: "active", priority: 0, color: PALETTE[get().tables.projects.size % PALETTE.length]!,
    startDate: today(), targetDate: null, briefPageId: null, sortKey: now,
  };
  const changes: Change[] = [
    { table: "projects", before: null, after: project },
    { table: "opportunities", before: o, after: { ...o, projectId: project.id, stage: "won", updatedAt: now } },
  ];
  for (const pid of [o.personId, o.orgId]) if (pid) changes.push({ table: "relations", before: null, after: { ...base(now), kind: "ref", fromType: "project", fromId: project.id, toType: "person", toId: pid } as Relation });
  commit("Turn opportunity into project", changes);
  return project;
}

export interface PeopleIndex {
  lastContact: Map<Id, string>;
  interactionsOf: Map<Id, Interaction[]>;
  membersOf: Map<Id, Person[]>;
  tasksOf: Map<Id, Task[]>;
  opportunitiesOf: Map<Id, Opportunity[]>;
}
let peopleCache: { pv: number; iv: number; tv: number; ov: number; idx: PeopleIndex } | null = null;

export function peopleIndex(): PeopleIndex {
  const { versions: v, tables } = get();
  if (peopleCache && peopleCache.pv === v.people && peopleCache.iv === v.interactions && peopleCache.tv === v.tasks && peopleCache.ov === v.opportunities) return peopleCache.idx;
  const push = <T>(m: Map<Id, T[]>, k: Id, x: T) => (m.get(k) ?? m.set(k, []).get(k)!).push(x);
  const interactionsOf = new Map<Id, Interaction[]>();
  for (const i of tables.interactions.values()) if (!i.deletedAt) for (const pid of i.personIds) push(interactionsOf, pid, i);
  for (const l of interactionsOf.values()) l.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
  const membersOf = new Map<Id, Person[]>();
  for (const p of tables.people.values()) if (!p.deletedAt && p.orgId) push(membersOf, p.orgId, p);
  const tasksOf = new Map<Id, Task[]>();
  for (const t of tables.tasks.values()) if (!t.deletedAt && t.assigneeId) push(tasksOf, t.assigneeId, t);
  const opportunitiesOf = new Map<Id, Opportunity[]>();
  for (const o of tables.opportunities.values()) {
    if (o.deletedAt) continue;
    if (o.personId) push(opportunitiesOf, o.personId, o);
    if (o.orgId && o.orgId !== o.personId) push(opportunitiesOf, o.orgId, o);
  }
  const idx = { lastContact: lastContactIndex(tables.interactions.values()), interactionsOf, membersOf, tasksOf, opportunitiesOf };
  peopleCache = { pv: v.people, iv: v.interactions, tv: v.tasks, ov: v.opportunities, idx };
  return idx;
}

// ---- Learning, skills and interests ---------------------------------------------

export function createSkill(input: Partial<Skill> & { name: string }): Skill {
  const now = Date.now();
  const s: Skill = {
    ...base(now), kind: "skill", level: 0, targetLevel: 3, priority: 2, goalId: null, projectIds: [], color: PALETTE[get().tables.skills.size % PALETTE.length]!,
    notes: "", questions: "", roadmap: [], history: [], pageId: null, archivedAt: null, sortKey: now,
    ...input, name: input.name.trim() || "Untitled",
  };
  commit(`Add ${s.kind === "skill" ? "skill" : s.kind === "interest" ? "interest" : "research topic"}`, [{ table: "skills", before: null, after: s }]);
  return s;
}

/** Changes the current level and keeps the change in the skill's history. */
export function setSkillLevel(id: Id, level: number, note = "") {
  const s = getRecord("skills", id);
  if (!s || s.level === level) return;
  patchRecord("skills", id, { level, history: [...s.history, { at: Date.now(), level, note: note.trim() }] }, "Update level");
}

/** Learning objectives generate practice tasks: one task per roadmap step, linked both ways. */
export function stepToTask(skillId: Id, stepId: Id, dueDate: string | null = null): Task | undefined {
  const s = getRecord("skills", skillId);
  const step = s?.roadmap.find((x) => x.id === stepId);
  if (!s || !step) return undefined;
  if (step.taskId) {
    const t = getRecord("tasks", step.taskId);
    if (t && !t.deletedAt) return t;
  }
  const now = Date.now();
  const projectId = s.projectIds.find((pid) => getRecord("projects", pid) && !getRecord("projects", pid)!.deletedAt) ?? null;
  const task: Task = {
    ...base(now), title: `Practice: ${step.title}`, notes: `From the roadmap for ${s.name}.`, status: "todo", priority: 0, dueDate, startDate: null, someday: false,
    parentId: null, completedAt: null, sortKey: -now, skillId, projectId,
  };
  commit("Create practice task", [
    { table: "tasks", before: null, after: task },
    { table: "skills", before: s, after: { ...s, roadmap: s.roadmap.map((x) => (x.id === stepId ? { ...x, taskId: task.id } : x)), updatedAt: now } },
  ]);
  return task;
}

/** A notes page for a skill or a learning item, created on first use. */
export function ensureLearningPage(table: "skills" | "learningItems", id: Id): Page | undefined {
  const rec = getRecord(table, id) as Skill | LearningItem | undefined;
  if (!rec) return undefined;
  if (rec.pageId && getRecord("pages", rec.pageId) && !getRecord("pages", rec.pageId)!.deletedAt) return getRecord("pages", rec.pageId);
  const now = Date.now();
  const title = `${"name" in rec ? rec.name : rec.title} — notes`;
  const page: Page = { ...base(now), title, doc: { type: "doc", content: [{ type: "paragraph" }] }, content: "", parentId: null, pinned: false, sortKey: now };
  commit("Create notes", [
    { table: "pages", before: null, after: page },
    { table, before: rec, after: { ...rec, pageId: page.id, updatedAt: now } } as Change,
    { table: "relations", before: null, after: { ...base(now), kind: "ref", fromType: "page", fromId: page.id, toType: table === "skills" ? "skill" : "learning", toId: id } as Relation },
  ]);
  return page;
}

export function createLearningItem(input: Partial<LearningItem> & { title: string }): LearningItem {
  const now = Date.now();
  const i: LearningItem = {
    ...base(now), kind: "book", status: "queued", author: "", url: "", skillIds: [], progress: 0, total: null, rating: null, notes: "", pageId: null,
    startedAt: null, finishedAt: null, sortKey: now,
    ...input, title: input.title.trim() || "Untitled",
  };
  commit("Add to library", [{ table: "learningItems", before: null, after: i }]);
  return i;
}

/** Moving to "in progress" or "finished" stamps the dates. */
export function setLearningStatus(id: Id, status: LearningItem["status"]) {
  const i = getRecord("learningItems", id);
  if (!i || i.status === status) return;
  const t = today();
  patchRecord("learningItems", id, {
    status,
    startedAt: i.startedAt ?? (status === "active" || status === "done" ? t : null),
    finishedAt: status === "done" ? t : null,
    progress: status === "done" && i.total ? i.total : i.progress,
  }, status === "done" ? "Finish" : "Change status");
}

export interface LearningIndex {
  /** Study minutes per skill (all time). */
  minutesOf: Map<Id, number>;
  itemsOf: Map<Id, LearningItem[]>;
  tasksOf: Map<Id, Task[]>;
}
let learnCache: { tv: number; lv: number; kv: number; idx: LearningIndex } | null = null;

export function learningIndex(): LearningIndex {
  const { versions: v, tables } = get();
  if (learnCache && learnCache.tv === v.timeEntries && learnCache.lv === v.learningItems && learnCache.kv === v.tasks) return learnCache.idx;
  const minutesOf = new Map<Id, number>();
  const now = Date.now();
  for (const e of tables.timeEntries.values()) {
    if (e.deletedAt) continue;
    const sid = e.skillId ?? (e.taskId ? tables.tasks.get(e.taskId)?.skillId : null);
    const ids = new Set<Id>(sid ? [sid] : []);
    if (e.learningId) for (const k of tables.learningItems.get(e.learningId)?.skillIds ?? []) ids.add(k);
    for (const k of ids) minutesOf.set(k, (minutesOf.get(k) ?? 0) + ((e.end ?? now) - e.start) / 60_000);
  }
  const itemsOf = new Map<Id, LearningItem[]>();
  for (const i of tables.learningItems.values()) if (!i.deletedAt) for (const k of i.skillIds) (itemsOf.get(k) ?? itemsOf.set(k, []).get(k)!).push(i);
  const tasksOf = new Map<Id, Task[]>();
  for (const t of tables.tasks.values()) if (!t.deletedAt && t.skillId) (tasksOf.get(t.skillId) ?? tasksOf.set(t.skillId, []).get(t.skillId)!).push(t);
  learnCache = { tv: v.timeEntries, lv: v.learningItems, kv: v.tasks, idx: { minutesOf, itemsOf, tasksOf } };
  return learnCache.idx;
}

// ---- Finance ----------------------------------------------------------------------

function localeCurrency(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    const byRegion: Record<string, string> = { US: "USD", GB: "GBP", AU: "AUD", CA: "CAD", NZ: "NZD", JP: "JPY", CH: "CHF", IN: "INR", SG: "SGD", CN: "CNY", SE: "SEK", NO: "NOK", DK: "DKK", HK: "HKD", ZA: "ZAR", BR: "BRL", MX: "MXN" };
    const euro = ["DE", "FR", "ES", "IT", "NL", "IE", "AT", "BE", "PT", "FI", "GR", "LU", "SK", "SI", "EE", "LV", "LT", "MT", "CY", "HR"];
    if (region && euro.includes(region)) return "EUR";
    return (region && byRegion[region]) || "USD";
  } catch {
    return "USD";
  }
}

/** The active workspace's base currency and exchange rates. */
export function financeSettings(): FxSettings {
  const { workspaces, activeWorkspaceId } = get();
  const ws = workspaces.find((w) => w.id === activeWorkspaceId);
  return ws?.finance ?? { baseCurrency: localeCurrency(), rates: {} };
}

export async function setFinanceSettings(patch: Partial<FxSettings>) {
  const id = get().activeWorkspaceId;
  if (!id) return;
  await updateWorkspace(id, { finance: { ...financeSettings(), ...patch } });
}

export function createAccount(input: Partial<Account> & { name: string }): Account {
  const now = Date.now();
  const a: Account = {
    ...base(now), type: "checking", currency: financeSettings().baseCurrency, opening: 0, valuations: [], business: false,
    color: PALETTE[get().tables.accounts.size % PALETTE.length]!, archivedAt: null, sortKey: now,
    ...input, name: input.name.trim() || "Account",
  };
  commit("Add account", [{ table: "accounts", before: null, after: a }]);
  return a;
}

/** Soft-deletes an account with its transactions; restoring brings both back. */
export function deleteAccount(id: Id) {
  const a = getRecord("accounts", id);
  if (!a) return;
  const now = Date.now();
  const changes: Change[] = [{ table: "accounts", before: a, after: { ...a, deletedAt: now, updatedAt: now } }];
  for (const t of get().tables.transactions.values()) if (t.accountId === id && !t.deletedAt) changes.push({ table: "transactions", before: t, after: { ...t, deletedAt: now, updatedAt: now } });
  commit("Delete account", changes);
}

export function addValuation(accountId: Id, date: string, value: number) {
  const a = getRecord("accounts", accountId);
  if (!a) return;
  const valuations = [...a.valuations.filter((v) => v.date !== date), { date, value }].sort((x, y) => (x.date < y.date ? -1 : 1));
  patchRecord("accounts", accountId, { valuations }, "Update value");
}

export function createTransaction(input: Partial<Transaction> & { amount: number }): Transaction {
  const now = Date.now();
  const acc = input.accountId ? getRecord("accounts", input.accountId) : undefined;
  const t: Transaction = {
    ...base(now), date: today(), currency: acc?.currency ?? financeSettings().baseCurrency, accountId: null, category: "", payee: "", notes: "",
    business: acc?.business ?? false, projectId: null, personId: null, recurringId: null, transferId: null,
    ...input,
  };
  commit(t.amount >= 0 ? "Add income" : "Add expense", [{ table: "transactions", before: null, after: t }]);
  return t;
}

/** Edits a transaction; transfers keep both halves in step (date and mirrored amount). */
export function updateTransaction(id: Id, patch: Partial<Transaction>, label = "Edit transaction") {
  const t = getRecord("transactions", id);
  if (!t) return;
  const now = Date.now();
  const changes: Change[] = [{ table: "transactions", before: t, after: { ...t, ...patch, updatedAt: now } }];
  const other = t.transferId ? getRecord("transactions", t.transferId) : undefined;
  if (other && (patch.date !== undefined || patch.amount !== undefined)) {
    const mirror: Partial<Transaction> = {};
    if (patch.date !== undefined) mirror.date = patch.date;
    if (patch.amount !== undefined && other.currency === t.currency) mirror.amount = -patch.amount;
    changes.push({ table: "transactions", before: other, after: { ...other, ...mirror, updatedAt: now } });
  }
  commit(label, changes);
}

/** Deletes transactions (and the other half of transfers). Undoable. */
export function deleteTransactions(ids: Id[]) {
  const now = Date.now();
  const all = new Set(ids);
  for (const id of ids) {
    const o = getRecord("transactions", id)?.transferId;
    if (o) all.add(o);
  }
  const changes: Change[] = [];
  for (const id of all) {
    const t = getRecord("transactions", id);
    if (t && !t.deletedAt) changes.push({ table: "transactions", before: t, after: { ...t, deletedAt: now, updatedAt: now } });
  }
  commit(changes.length > 1 ? `Delete ${changes.length} transactions` : "Delete transaction", changes);
}

/** Moves money between accounts: two linked transactions that don't count as income or spending. */
export function createTransfer(fromId: Id, toId: Id, amount: number, date = today(), receivedAmount?: number) {
  const from = getRecord("accounts", fromId);
  const to = getRecord("accounts", toId);
  if (!from || !to || fromId === toId || amount <= 0) return;
  const now = Date.now();
  const outId = newId(now);
  const inId = newId(now + 1);
  const common = { workspaceId: wsId(), createdAt: now, updatedAt: now, deletedAt: null, date, category: TRANSFER, notes: "", business: false, projectId: null, personId: null, recurringId: null };
  const out: Transaction = { ...common, id: outId, amount: -amount, currency: from.currency, accountId: fromId, payee: `To ${to.name}`, transferId: inId };
  const inn: Transaction = { ...common, id: inId, amount: receivedAmount ?? amount, currency: to.currency, accountId: toId, payee: `From ${from.name}`, transferId: outId };
  commit("Transfer", [{ table: "transactions", before: null, after: out }, { table: "transactions", before: null, after: inn }]);
}

/** Adds imported rows to an account, skipping rows already imported (same fingerprint in the same account). */
export function importTransactions(rows: PlannedTxn[], accountId: Id | null, currency: string): { added: number; duplicates: number } {
  const now = Date.now();
  const existing = new Set<string>();
  for (const t of get().tables.transactions.values()) if (!t.deletedAt && t.importKey && t.accountId === accountId) existing.add(t.importKey);
  const acc = accountId ? getRecord("accounts", accountId) : undefined;
  const changes: Change[] = [];
  let duplicates = 0;
  rows.forEach((r, i) => {
    if (existing.has(r.importKey)) return void duplicates++;
    existing.add(r.importKey);
    const t: Transaction = {
      id: newId(now + i), workspaceId: wsId(), createdAt: now, updatedAt: now, deletedAt: null, date: r.date, amount: r.amount, currency, accountId,
      category: r.category, payee: r.payee, notes: r.notes, business: acc?.business ?? false, projectId: null, personId: null, recurringId: null, transferId: null,
      importKey: r.importKey,
    };
    changes.push({ table: "transactions", before: null, after: t });
  });
  commit(`Import ${changes.length} transactions`, changes);
  return { added: changes.length, duplicates };
}

export function setBudget(category: string, amount: number, currency = financeSettings().baseCurrency) {
  const existing = [...get().tables.budgets.values()].find((b) => !b.deletedAt && b.category === category);
  if (existing) {
    if (amount <= 0) commit("Remove budget", [{ table: "budgets", before: existing, after: { ...existing, deletedAt: Date.now(), updatedAt: Date.now() } }]);
    else patchRecord("budgets", existing.id, { amount, currency }, "Edit budget");
    return;
  }
  if (amount <= 0) return;
  const b: Budget = { ...base(), category, amount, currency };
  commit("Add budget", [{ table: "budgets", before: null, after: b }]);
}

export function createRecurring(input: Partial<RecurringItem> & { name: string; amount: number }): RecurringItem {
  const now = Date.now();
  const r: RecurringItem = {
    ...base(now), kind: input.amount >= 0 ? "income" : "subscription", currency: financeSettings().baseCurrency, accountId: null, category: "",
    recurrence: { freq: "monthly", interval: 1, from: "due" }, nextDate: today(), active: true, business: false, projectId: null, url: "", notes: "",
    ...input, name: input.name.trim() || "Untitled",
  };
  commit("Add recurring item", [{ table: "recurring", before: null, after: r }]);
  return r;
}

/** Records every due occurrence up to `upTo` as transactions and moves the next date on. One undo step. */
export function postRecurring(ids: Id[], upTo = today()): number {
  const now = Date.now();
  const changes: Change[] = [];
  let n = 0;
  for (const id of ids) {
    const r = getRecord("recurring", id);
    if (!r || r.deletedAt || !r.active) continue;
    const dates = dueDates(r, upTo);
    if (!dates.length) continue;
    for (const date of dates) {
      changes.push({ table: "transactions", before: null, after: {
        id: newId(now + n), workspaceId: wsId(), createdAt: now, updatedAt: now, deletedAt: null, date, amount: r.amount, currency: r.currency, accountId: r.accountId,
        category: r.category || (r.kind === "subscription" ? "Subscriptions" : ""), payee: r.name, notes: "", business: r.business, projectId: r.projectId, personId: null,
        recurringId: r.id, transferId: null,
      } as Transaction });
      n++;
    }
    const last = dates[dates.length - 1]!;
    const next = nextOccurrenceAfter(r, last);
    changes.push({ table: "recurring", before: r, after: { ...r, nextDate: next, active: r.recurrence.until && next > r.recurrence.until ? false : r.active, updatedAt: now } });
  }
  commit(n === 1 ? "Record payment" : `Record ${n} payments`, changes);
  return n;
}

const nextOccurrenceAfter = (r: RecurringItem, after: string) => nextOccurrence(r.recurrence, r.nextDate, after);

export function createSavingsGoal(input: Partial<SavingsGoal> & { name: string; target: number }): SavingsGoal {
  const g: SavingsGoal = {
    ...base(), currency: financeSettings().baseCurrency, accountId: null, saved: 0, targetDate: null, goalId: null, color: PALETTE[get().tables.savingsGoals.size % PALETTE.length]!,
    ...input, name: input.name.trim() || "Savings goal",
  };
  commit("Add savings goal", [{ table: "savingsGoals", before: null, after: g }]);
  return g;
}

let finCache: { v: number; idx: FinanceIndex } | null = null;
/** Transactions by account and newest first, rebuilt once per change to transactions. */
export function financeIndex(): FinanceIndex {
  const { versions, tables } = get();
  if (finCache?.v === versions.transactions) return finCache.idx;
  finCache = { v: versions.transactions, idx: buildFinanceIndex(tables.transactions.values()) };
  return finCache.idx;
}

/** `count` transactions in a "[test] Account", for performance testing. */
export async function generateTestFinance(count: number) {
  if (!adapter) return;
  const workspaceId = wsId();
  const now = Date.now();
  const acc: Account = { ...base(now), name: "[test] Account", type: "checking", currency: financeSettings().baseCurrency, opening: 500_000, valuations: [], business: false, color: PALETTE[0]!, archivedAt: null, sortKey: now };
  await adapter.putMany("accounts", [acc]);
  const cats = ["Groceries", "Dining", "Transport", "Software", "Housing", "Utilities", "Shopping", "Salary"];
  const payees = ["Market", "Café", "Metro", "Cloud host", "Landlord", "Power co", "Store", "Employer"];
  const t0 = today();
  for (let start = 0; start < count; start += 5000) {
    const batch: Transaction[] = [];
    for (let i = start; i < Math.min(count, start + 5000); i++) {
      const k = i % cats.length;
      batch.push({
        id: newId(now - i - 3_000_000), workspaceId, createdAt: now - i, updatedAt: now - i, deletedAt: null, date: addDays(t0, -Math.floor(i / 12)),
        amount: k === 7 ? 420_000 : -(((i * 7919) % 15_000) + 150), currency: acc.currency, accountId: acc.id, category: cats[k]!, payee: `[test] ${payees[k]} ${i % 50}`,
        notes: "", business: false, projectId: null, personId: null, recurringId: null, transferId: null,
      });
    }
    await adapter.putMany("transactions", batch);
  }
  await switchWorkspace(workspaceId, { fresh: true });
}

/** Removes generated finance data ("[test] " accounts and their transactions). */
export async function removeTestFinance() {
  if (!adapter) return;
  const { tables } = get();
  const accs = new Set([...tables.accounts.values()].filter((a) => a.name.startsWith("[test] ")).map((a) => a.id));
  const txns = [...tables.transactions.values()].filter((t) => t.accountId && accs.has(t.accountId)).map((t) => t.id);
  for (let s = 0; s < txns.length; s += 5000) await adapter.deleteMany("transactions", txns.slice(s, s + 5000));
  await adapter.deleteMany("accounts", [...accs]);
}

// ---- Resources --------------------------------------------------------------------

export function createResource(input: Partial<Resource> & { kind: Resource["kind"] }): Resource {
  const now = Date.now();
  const r: Resource = {
    ...base(now), title: "", url: "", attachmentId: null, fileName: "", mime: "", size: 0, content: "", language: "", description: "", tags: [], collection: "",
    starred: false, sortKey: now, ...input,
  };
  if (!r.title.trim()) r.title = r.fileName || r.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || "Untitled";
  commit(r.kind === "file" ? "Add file" : r.kind === "link" ? "Add link" : r.kind === "snippet" ? "Add snippet" : "Add note", [{ table: "resources", before: null, after: r }]);
  return r;
}

/**
 * Stores files as content-addressed attachments and adds a resource for each.
 * A file that's already in the library (same bytes) isn't added twice.
 */
export async function addResourceFiles(files: File[], extra: Partial<Resource> = {}): Promise<{ added: Resource[]; existing: Resource[] }> {
  const added: Resource[] = [];
  const existing: Resource[] = [];
  const now = Date.now();
  const byAttachment = new Map<string, Resource>();
  for (const r of get().tables.resources.values()) if (!r.deletedAt && r.attachmentId) byAttachment.set(r.attachmentId, r);
  const changes: Change[] = [];
  for (const [i, f] of files.entries()) {
    const id = await saveAttachment(f);
    const dupe = byAttachment.get(id);
    if (dupe) {
      existing.push(dupe);
      continue;
    }
    const r: Resource = {
      ...base(now + i), kind: "file", title: f.name.replace(/\.[^.]+$/, "") || f.name, url: "", attachmentId: id, fileName: f.name, mime: f.type || "application/octet-stream",
      size: f.size, content: "", language: "", description: "", tags: [], collection: "", starred: false, sortKey: now + i, ...extra,
    };
    byAttachment.set(id, r);
    added.push(r);
    changes.push({ table: "resources", before: null, after: r });
  }
  commit(added.length === 1 ? "Add file" : `Add ${added.length} files`, changes);
  return { added, existing };
}

/** Reads an attachment's bytes (for previews of text files). */
export async function attachmentText(id: string, max = 200_000): Promise<string | null> {
  const a = await adapter?.getAttachment(id);
  if (!a) return null;
  return new TextDecoder().decode(a.bytes.slice(0, max));
}

// ---- Insights -----------------------------------------------------------------------

export function insightsSettings(): NonNullable<Workspace["insights"]> {
  const { workspaces, activeWorkspaceId } = get();
  return workspaces.find((w) => w.id === activeWorkspaceId)?.insights ?? { priorities: {}, hidden: [] };
}

export async function setInsightsSettings(patch: Partial<NonNullable<Workspace["insights"]>>) {
  const id = get().activeWorkspaceId;
  if (!id) return;
  await updateWorkspace(id, { insights: { ...insightsSettings(), ...patch } });
}
