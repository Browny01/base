import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CalendarDays, CircleCheck, Moon, Plus, Sun, Archive } from "lucide-react";
import { Button, EmptyState, Kbd } from "@/design/ui";
import { createTask, toggleTaskDone, useData, getRecord } from "@/data/store";
import { addDays, formatDueDate, today, toLocalDate } from "@/domain/dates";
import { isTaskOpen, type Id, type Priority, type Task } from "@/domain/types";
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
  const onSelect = useCallback((id: Id) => setSelection({ kind: "task", id }), []);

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
  }, [focused, rows, taskIndexes, virtualizer, onToggle]);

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
        {rows.length === 0 && !composing ? (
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
                  selected={selection === row.id}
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
