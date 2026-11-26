import { Target, Timer, ArrowRight, Calendar, CalendarClock, CalendarX, Check, CircleDashed, CircleDot, Clock3, Moon, PanelRight, RotateCcw, Trash2, XCircle } from "lucide-react";
import type { MenuEntry } from "@/design/ui";
import { getRecord, patchMany, patchRecord, softDelete, startFocus, startTimer, toggleTaskDone } from "@/data/store";
import { addDays, nextWeek, today } from "@/domain/dates";
import { PRIORITY_LABEL, STATUS_LABEL, type Id, type Priority, type Task, type TaskStatus } from "@/domain/types";
import { toast } from "@/state/toasts";
import { useUi } from "@/state/ui";

export function scheduleTask(id: Id, when: "today" | "tomorrow" | "next-week" | "someday" | "none") {
  const t = today();
  const patch: Partial<Task> =
    when === "someday"
      ? { someday: true, dueDate: null }
      : when === "none"
        ? { dueDate: null, someday: false }
        : { someday: false, dueDate: when === "today" ? t : when === "tomorrow" ? addDays(t, 1) : nextWeek(t) };
  patchRecord("tasks", id, patch, "Schedule task");
}

export function setPriority(id: Id, priority: Priority) {
  patchRecord("tasks", id, { priority }, "Set priority");
}

export function setStatus(id: Id, status: TaskStatus) {
  const done = status === "done" || status === "cancelled";
  patchRecord("tasks", id, { status, completedAt: done ? Date.now() : null }, "Set status");
}

export function deleteTasks(ids: Id[]) {
  if (!ids.length) return;
  const first = getRecord("tasks", ids[0]!);
  softDelete("tasks", ids, ids.length > 1 ? "Delete tasks" : "Delete task");
  toast({
    title: ids.length > 1 ? `Deleted ${ids.length} tasks` : `Deleted “${first?.title ?? "task"}”`,
    action: { label: "Undo", run: () => patchMany("tasks", ids, { deletedAt: null }, "Restore task") },
  });
}

const STATUS_ICON = { todo: CircleDashed, in_progress: CircleDot, waiting: Clock3, done: Check, cancelled: XCircle };

export function taskMenu(task: Task): MenuEntry[] {
  const done = task.status === "done";
  return [
    { label: done ? "Reopen" : "Complete", icon: done ? RotateCcw : Check, hint: "X", onSelect: () => toggleTaskDone(task.id) },
    {
      type: "submenu",
      label: "Status",
      icon: CircleDot,
      items: (Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => ({
        label: STATUS_LABEL[s],
        icon: STATUS_ICON[s],
        checked: task.status === s,
        onSelect: () => setStatus(task.id, s),
      })),
    },
    {
      type: "submenu",
      label: "Priority",
      icon: ArrowRight,
      items: ([1, 2, 3, 4, 0] as Priority[]).map((p) => ({
        label: PRIORITY_LABEL[p],
        hint: String(p),
        checked: task.priority === p,
        onSelect: () => setPriority(task.id, p),
      })),
    },
    {
      type: "submenu",
      label: "Schedule",
      icon: Calendar,
      items: [
        { label: "Today", icon: Calendar, hint: "T", onSelect: () => scheduleTask(task.id, "today") },
        { label: "Tomorrow", icon: CalendarClock, onSelect: () => scheduleTask(task.id, "tomorrow") },
        { label: "Next week", icon: CalendarClock, onSelect: () => scheduleTask(task.id, "next-week") },
        { label: "Someday", icon: Moon, onSelect: () => scheduleTask(task.id, "someday") },
        { type: "separator" },
        { label: "Remove date", icon: CalendarX, onSelect: () => scheduleTask(task.id, "none") },
      ],
    },
    { type: "separator" },
    { label: "Start timer", icon: Timer, onSelect: () => startTimer({ taskId: task.id }) },
    { label: "Focus for 25 minutes", icon: Target, onSelect: () => startFocus(25, task.id) },
    { label: "Show details", icon: PanelRight, onSelect: () => useUi.setState({ selection: { kind: "task", id: task.id }, inspectorOpen: true }) },
    { type: "separator" },
    { label: "Delete", icon: Trash2, danger: true, hint: "⌫", onSelect: () => deleteTasks([task.id]) },
  ];
}

export { STATUS_ICON };
