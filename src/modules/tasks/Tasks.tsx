import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CalendarDays, CircleCheck, Moon, Plus, Sun, Archive, X } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton, Kbd } from "@/design/ui";
import { createTask, toggleTaskDone, useData, getRecord, patchMany, patchRecord } from "@/data/store";
import { addDays, formatDueDate, today, toLocalDate } from "@/domain/dates";
import { PRIORITY_LABEL, isTaskOpen, type Id, type Priority, type Task } from "@/domain/types";
import { navigate, setSelection, useUi } from "@/state/ui";
import { isEditableTarget, isOverlayOpen } from "@/app/shortcuts";
import { TASK_VIEWS, type TaskView } from "@/app/routes";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { TaskRow } from "./TaskRow";
import { deleteTasks, scheduleTask, setPriority } from "./taskActions";

type Row = { type: "header"; key: string; label: string; count: number } | { type: "task"; key: string; id: Id };

const DENSITY_ROW = { compact: 30 * 0.88, default: 30, comfortable: 30 * 1.14 } as const;

const byPriorityThenOrder = (a: Task, b: Task) => {
  const pa = a.priority === 0 ? 9 : a.priority;
  const pb = b.priority === 0 ? 9 : b.priority;
  return pa - pb || a.sortKey - b.sortKey;
};

/** Pure view query — unit tested in tests/unit/taskViews.test.ts. */
export function buildRows(view: TaskView, tasks: Iterable<Task>, keep: ReadonlySet<Id>, now = today()): Row[] {
  const visible = (t: Task) => !t.deletedAt && (isTaskOpen(t) || keep.has(t.id));
  const list: Task[] = [];
  for (const t of tasks) {
    if (t.deletedAt) continue;
    switch (view) {
      case "today":
        if (visible(t) && !t.someday && ((t.dueDate && t.dueDate <= now) || (t.startDate && t.startDate <= now))) list.push(t);
        break;
      case "upcoming":
        if (visible(t) && t.dueDate && t.dueDate > now) list.push(t);
        break;
      case "matrix":
      case "anytime":
        // Subtasks live under their parent unless they have their own date.
        if (visible(t) && !t.someday && (!t.parentId || t.dueDate)) list.push(t);
        break;
      case "someday":
        if (visible(t) && t.someday && !t.parentId) list.push(t);
        break;
      case "logbook":
        if (!isTaskOpen(t) || keep.has(t.id)) list.push(t);
        break;
    }
  }
  const rows: Row[] = [];
  const group = (label: string, items: Task[]) => {
    if (!items.length) return;
    rows.push({ type: "header", key: `h:${label}`, label, count: items.length });
    for (const t of items) rows.push({ type: "task", key: t.id, id: t.id });
  };
  if (view === "today") {
    const overdue = list.filter((t) => t.dueDate && t.dueDate < now).sort(byPriorityThenOrder);
    const rest = list.filter((t) => !(t.dueDate && t.dueDate < now)).sort(byPriorityThenOrder);
    if (overdue.length) {
      group("Overdue", overdue);
      group("Today", rest);
    } else for (const t of rest) rows.push({ type: "task", key: t.id, id: t.id });
  } else if (view === "upcoming") {
    list.sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || byPriorityThenOrder(a, b));
    let cur = "";
    let bucket: Task[] = [];
    for (const t of list) {
      if (t.dueDate !== cur) {
        group(cur ? formatDueDate(cur, now) : "", bucket);
        cur = t.dueDate!;
        bucket = [];
      }
      bucket.push(t);
    }
    group(cur ? formatDueDate(cur, now) : "", bucket);
  } else if (view === "logbook") {
    list.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    let cur = "";
    let bucket: Task[] = [];
    for (const t of list) {
      const d = toLocalDate(new Date(t.completedAt ?? t.updatedAt));
      if (d !== cur) {
        group(cur ? formatDueDate(cur, now) : "", bucket);
        cur = d;
        bucket = [];
      }
      bucket.push(t);
    }
    group(cur ? formatDueDate(cur, now) : "", bucket);
  } else {
    list.sort(byPriorityThenOrder);
    for (const t of list) rows.push({ type: "task", key: t.id, id: t.id });
  }
  return rows;
}

const EMPTY: Record<TaskView, { icon: typeof Sun; title: string; text: string }> = {
  today: { icon: Sun, title: "Nothing due today", text: "Tasks scheduled for today and anything overdue appear here." },
  upcoming: { icon: CalendarDays, title: "Nothing upcoming", text: "Tasks with a future due date are grouped here by day." },
  anytime: { icon: CircleCheck, title: "No open tasks", text: "Every open task that isn't parked in Someday." },
  someday: { icon: Moon, title: "Someday is empty", text: "Park ideas and maybe-later tasks here so they stay out of your way." },
  logbook: { icon: Archive, title: "No completed tasks yet", text: "Completed and cancelled tasks are kept here." },
  matrix: { icon: CircleCheck, title: "No open tasks", text: "Open tasks sorted by importance (priority) and urgency (due date)." },
};

export function TasksView({ view, scrollKey }: { view: TaskView; scrollKey: string }) {
  const tables = useData((s) => s.tables);
  const version = useData((s) => s.versions.tasks);
  const density = useUi((s) => s.appearance.density);
  const textSize = useUi((s) => s.appearance.textSize);
  const selection = useUi((s) => (s.selection?.kind === "task" ? s.selection.id : null));
  const { focused } = usePane();
  const [keep, setKeep] = useState<Set<Id>>(() => new Set());
  const [editing, setEditing] = useState<Id | null>(null);
  const [composing, setComposing] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildRows(view, tables.tasks.values(), keep), [view, tables, version, keep]);
  // Multi-select: ⌘/Ctrl-click toggles, Shift-click selects a range, Esc clears.
  const [multi, setMulti] = useState<Set<Id>>(() => new Set());
  const taskIdsRef = useRef<Id[]>([]);
  taskIdsRef.current = useMemo(() => rows.flatMap((r) => (r.type === "task" ? [r.id] : [])), [rows]);
  const taskIndexes = useMemo(() => rows.flatMap((r, i) => (r.type === "task" ? [i] : [])), [rows]);

  const rowH = DENSITY_ROW[density] * (textSize === "large" ? 1.06 : textSize === "xlarge" ? 1.12 : 1);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => bodyRef.current,
    estimateSize: (i) => (rows[i]?.type === "header" ? 36 : rowH),
    getItemKey: (i) => rows[i]!.key,
    overscan: 16,
    paddingStart: 6,
    paddingEnd: 48,
  });
  useEffect(() => virtualizer.measure(), [rowH, virtualizer]);

  const onToggle = useCallback((id: Id) => {
    setKeep((k) => new Set(k).add(id));
    toggleTaskDone(id);
  }, []);
  const onSelect = useCallback((id: Id, e?: React.MouseEvent) => {
    const cur = useUi.getState().selection;
    const anchor = cur?.kind === "task" ? cur.id : null;
    if (e && (e.metaKey || e.ctrlKey)) {
      setMulti((m) => {
        const next = new Set(m.size ? m : anchor ? [anchor] : []);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    } else if (e?.shiftKey && anchor) {
      const ids = taskIdsRef.current;
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      if (a !== -1 && b !== -1) setMulti(new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1)));
      return;
    } else setMulti(new Set());
    setSelection({ kind: "task", id });
  }, []);

  // "New" (⌘N / C) opens the inline composer when this view is focused.
  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => {
      e.preventDefault();
      setComposing(true);
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused]);

  // List keyboard navigation.
  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return;
      if (isOverlayOpen()) return;
      const sel = useUi.getState().selection;
      const selId = sel?.kind === "task" ? sel.id : null;
      const pos = selId ? taskIndexes.findIndex((i) => (rows[i] as { id: Id }).id === selId) : -1;
      const move = (d: number) => {
        if (!taskIndexes.length) return;
        const next = pos === -1 ? (d > 0 ? 0 : taskIndexes.length - 1) : Math.min(taskIndexes.length - 1, Math.max(0, pos + d));
        const rowIndex = taskIndexes[next]!;
        setSelection({ kind: "task", id: (rows[rowIndex] as { id: Id }).id });
        virtualizer.scrollToIndex(rowIndex, { align: "auto" });
      };
      const k = e.key;
      if (k === "Escape" && multi.size) return e.preventDefault(), setMulti(new Set());
      if (e.shiftKey && (k === "J" || k === "K" || k === "ArrowDown" || k === "ArrowUp") && selId) {
        e.preventDefault();
        const ids = taskIdsRef.current;
        const i = ids.indexOf(selId);
        const j = Math.max(0, Math.min(ids.length - 1, i + (k === "J" || k === "ArrowDown" ? 1 : -1)));
        setMulti((m) => new Set([...(m.size ? m : [selId]), ids[j]!]));
        move(k === "J" || k === "ArrowDown" ? 1 : -1);
        return;
      }
      if (multi.size > 1) {
        const ids = [...multi];
        if (k === "x") return e.preventDefault(), bulkComplete(ids);
        if (k === "Backspace" || k === "Delete") return e.preventDefault(), deleteTasks(ids), setMulti(new Set());
        if (k.length === 1 && "01234".includes(k)) return e.preventDefault(), patchMany("tasks", ids, { priority: Number(k) as Priority }, "Set priority");
        if (k === "t") return e.preventDefault(), patchMany("tasks", ids, { dueDate: today(), someday: false }, "Schedule tasks");
      }
      if (k === "j" || k === "ArrowDown") return e.preventDefault(), move(1);
      if (k === "k" || k === "ArrowUp") return e.preventDefault(), move(-1);
      if (!selId || !getRecord("tasks", selId)) return;
      if (k === "x" || k === " ") return e.preventDefault(), onToggle(selId);
      if (k === "Enter") return e.preventDefault(), setEditing(selId);
      if (k === "t") return e.preventDefault(), scheduleTask(selId, "today");
      if (k === "s") return e.preventDefault(), scheduleTask(selId, "someday");
      if (k === "Backspace" || k === "Delete") {
        e.preventDefault();
        move(1);
        if (useUi.getState().selection?.id === selId) move(-1);
        deleteTasks([selId]);
        return;
      }
      if ("01234".includes(k) && k.length === 1) return e.preventDefault(), setPriority(selId, Number(k) as Priority);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focused, rows, taskIndexes, virtualizer, onToggle, multi]);

  const open = rows.filter((r) => r.type === "task").length;
  const empty = EMPTY[view];

  return (
    <>
      <PaneHeader
        actions={
          <Button size="sm" variant="ghost" onClick={() => setComposing(true)}>
            <Plus strokeWidth={1.75} /> New task <Kbd keys="c" />
          </Button>
        }
      />
      <div className="view-toolbar" role="tablist" aria-label="Task views">
        {TASK_VIEWS.map((v) => (
          <button key={v.id} role="tab" aria-selected={v.id === view} className="view-tab" onClick={() => navigate({ kind: "tasks", view: v.id })}>
            {v.label}
          </button>
        ))}
        <span className="view-count tabular">{open.toLocaleString()} {open === 1 ? "task" : "tasks"}</span>
      </div>
      {composing && <Composer view={view} onClose={() => setComposing(false)} onCreated={(id) => setSelection({ kind: "task", id })} />}
      <PaneBody scrollKey={scrollKey} bodyRef={bodyRef}>
        {view === "matrix" ? (
          <Matrix tasks={rows.flatMap((r) => (r.type === "task" ? [tables.tasks.get(r.id)!] : []))} selection={selection} onSelect={onSelect} onToggle={onToggle} />
        ) : rows.length === 0 && !composing ? (
          <EmptyState
            icon={empty.icon}
            title={empty.title}
            actions={view !== "logbook" && <Button variant="secondary" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New task</Button>}
          >
            {empty.text}
          </EmptyState>
        ) : (
          <div role="listbox" aria-label="Tasks" className="vrows" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((vi) => {
              const row = rows[vi.index]!;
              const style: React.CSSProperties = { transform: `translateY(${vi.start}px)`, height: vi.size };
              if (row.type === "header") {
                return (
                  <div key={vi.key} className="list-group-head" style={style}>
                    <span>{row.label}</span>
                    <span className="faint tabular">{row.count}</span>
                  </div>
                );
              }
              return (
                <TaskRow
                  key={vi.key}
                  id={row.id}
                  index={vi.index}
                  style={style}
                  selected={selection === row.id || multi.has(row.id)}
                  editing={editing === row.id}
                  onSelect={onSelect}
                  onToggle={onToggle}
                  onEdit={setEditing}
                />
              );
            })}
          </div>
        )}
      </PaneBody>
      {multi.size > 1 && <BulkBar ids={[...multi]} onClear={() => setMulti(new Set())} />}
    </>
  );
}

function Composer({ view, onClose, onCreated }: { view: TaskView; onClose: () => void; onCreated: (id: Id) => void }) {
  const [title, setTitle] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const t = today();
  const defaults: Partial<Task> =
    view === "today" ? { dueDate: t } : view === "upcoming" ? { dueDate: addDays(t, 1) } : view === "someday" ? { someday: true } : {};
  const submit = () => {
    const value = title.trim();
    if (!value) return;
    const task = createTask({ title: value, ...defaults });
    onCreated(task.id);
    setTitle("");
  };
  const hint =
    view === "today" ? "Due today" : view === "upcoming" ? `Due ${formatDueDate(addDays(t, 1), t).toLowerCase()}` : view === "someday" ? "Someday" : "No date";
  return (
    <div className="composer">
      <span className="check" aria-hidden />
      <input
        ref={ref}
        className="composer-input"
        placeholder="Task title"
        aria-label="New task title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !title.trim() && onClose()}
      />
      <span className="composer-hint">{hint}</span>
      <span className="composer-hint"><Kbd keys="enter" /> save · <Kbd keys="escape" /> close</span>
    </div>
  );
}

function bulkComplete(ids: Id[]) {
  const open = ids.filter((id) => {
    const t = getRecord("tasks", id);
    return t && isTaskOpen(t);
  });
  // Recurring tasks go through toggleTaskDone so their next instance is created.
  const recurring = open.filter((id) => getRecord("tasks", id)?.recurrence);
  const plain = open.filter((id) => !recurring.includes(id));
  if (plain.length) patchMany("tasks", plain, { status: "done", completedAt: Date.now() }, `Complete ${plain.length} tasks`);
  for (const id of recurring) toggleTaskDone(id);
}

/** Actions for several selected tasks at once. */
function BulkBar({ ids, onClear }: { ids: Id[]; onClear: () => void }) {
  const projects = useData((s) => s.tables.projects);
  const t = today();
  return (
    <div className="bulk-bar" role="toolbar" aria-label={`${ids.length} tasks selected`}>
      <span className="bulk-count tabular">{ids.length} selected</span>
      <Button size="sm" onClick={() => bulkComplete(ids)}>Complete <Kbd keys="x" /></Button>
      <DropdownMenu
        side="top"
        trigger={<Button size="sm">Priority</Button>}
        items={([1, 2, 3, 4, 0] as Priority[]).map((p) => ({ label: PRIORITY_LABEL[p], hint: String(p), onSelect: () => patchMany("tasks", ids, { priority: p }, "Set priority") }))}
      />
      <DropdownMenu
        side="top"
        trigger={<Button size="sm">Schedule</Button>}
        items={[
          { label: "Today", hint: "T", onSelect: () => patchMany("tasks", ids, { dueDate: t, someday: false }, "Schedule tasks") },
          { label: "Tomorrow", onSelect: () => patchMany("tasks", ids, { dueDate: addDays(t, 1), someday: false }, "Schedule tasks") },
          { label: "Next week", onSelect: () => patchMany("tasks", ids, { dueDate: addDays(t, 7), someday: false }, "Schedule tasks") },
          { label: "Someday", onSelect: () => patchMany("tasks", ids, { dueDate: null, someday: true }, "Move to someday") },
          { type: "separator" },
          { label: "Remove date", onSelect: () => patchMany("tasks", ids, { dueDate: null }, "Clear dates") },
        ]}
      />
      <DropdownMenu
        side="top"
        trigger={<Button size="sm">Project</Button>}
        items={[
          { label: "No project", onSelect: () => patchMany("tasks", ids, { projectId: null, milestoneId: null }, "Remove from project") },
          { type: "separator" },
          ...[...projects.values()].filter((p) => !p.deletedAt && p.status !== "completed" && p.status !== "cancelled")
            .map((p) => ({ label: p.name, onSelect: () => patchMany("tasks", ids, { projectId: p.id, milestoneId: null }, "Move to project") })),
        ]}
      />
      <Button size="sm" variant="ghost" style={{ color: "var(--danger)" }} onClick={() => (deleteTasks(ids), onClear())}>Delete</Button>
      <IconButton icon={X} size="sm" label="Clear selection" onClick={onClear} />
    </div>
  );
}

const MATRIX: Array<{ key: string; title: string; hint: string; important: boolean; urgent: boolean }> = [
  { key: "do", title: "Do now", hint: "Important · urgent", important: true, urgent: true },
  { key: "schedule", title: "Schedule", hint: "Important · not urgent", important: true, urgent: false },
  { key: "delegate", title: "Delegate or batch", hint: "Urgent · less important", important: false, urgent: true },
  { key: "drop", title: "Drop or defer", hint: "Neither", important: false, urgent: false },
];

/** Importance = urgent/high priority. Urgency = due within 2 days or overdue. Drag to re-classify. */
function Matrix({ tasks, selection, onSelect, onToggle }: { tasks: Task[]; selection: Id | null; onSelect: (id: Id, e?: React.MouseEvent) => void; onToggle: (id: Id) => void }) {
  const t = today();
  const soon = addDays(t, 2);
  const classify = (x: Task) => ({ important: x.priority === 1 || x.priority === 2, urgent: !!x.dueDate && x.dueDate <= soon });
  const move = (id: Id, q: (typeof MATRIX)[number]) => {
    const x = getRecord("tasks", id);
    if (!x) return;
    const c = classify(x);
    const patch: Partial<Task> = {};
    if (q.important && !c.important) patch.priority = 2;
    if (!q.important && c.important) patch.priority = 3;
    if (q.urgent && !c.urgent) patch.dueDate = t;
    if (!q.urgent && c.urgent) patch.dueDate = addDays(t, 7);
    if (Object.keys(patch).length) patchRecord("tasks", id, patch, "Re-prioritise task");
  };
  return (
    <div className="matrix">
      {MATRIX.map((q) => {
        const items = tasks.filter((x) => {
          const c = classify(x);
          return c.important === q.important && c.urgent === q.urgent;
        });
        return (
          <section
            key={q.key}
            className="matrix-cell"
            data-q={q.key}
            aria-label={q.title}
            onDragOver={(e) => e.dataTransfer.types.includes("application/x-base-task") && e.preventDefault()}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("application/x-base-task");
              if (id) move(id, q);
            }}
          >
            <div className="matrix-head">
              <span>{q.title}</span>
              <span className="faint">{q.hint}</span>
              <span className="faint tabular" style={{ marginLeft: "auto" }}>{items.length}</span>
            </div>
            <div className="matrix-list">
              {items.slice(0, 200).map((x) => (
                <div key={x.id} draggable onDragStart={(e) => e.dataTransfer.setData("application/x-base-task", x.id)}>
                  <TaskRow id={x.id} selected={selection === x.id} editing={false} onSelect={onSelect} onToggle={onToggle} onEdit={() => {}} />
                </div>
              ))}
              {items.length > 200 && <div className="faint" style={{ padding: 8, fontSize: "var(--text-xs)" }}>{items.length - 200} more</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
