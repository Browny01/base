import { useState } from "react";
import { Plus } from "lucide-react";
import { ContextMenu, TaskCheck } from "@/design/ui";
import { toggleTaskDone } from "@/data/store";
import { formatDueDate, today } from "@/domain/dates";
import { isTaskOpen, type Task } from "@/domain/types";
import { taskMenu } from "../tasks/taskActions";

/** Compact task list with an add row, for tasks attached to a person or a skill. */
export function MiniTasks({ tasks, onAdd, placeholder, empty }: { tasks: Task[]; onAdd: (title: string) => void; placeholder: string; empty?: string }) {
  const [title, setTitle] = useState("");
  const [showDone, setShowDone] = useState(false);
  const t = today();
  const open = tasks.filter(isTaskOpen).sort((a, b) => (a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : 1);
  const done = tasks.filter((x) => x.status === "done").sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  return (
    <div className="mod-tasks">
      {open.map((task) => <Row key={task.id} task={task} t={t} />)}
      {!open.length && empty && <div className="faint mod-links-empty">{empty}</div>}
      <div className="mod-task-add">
        <Plus size={14} strokeWidth={1.75} className="faint" />
        <input className="composer-input" placeholder={placeholder} aria-label={placeholder} value={title} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && title.trim()) (onAdd(title.trim()), setTitle(""));
          }} />
      </div>
      {done.length > 0 && <button className="home-more" onClick={() => setShowDone((s) => !s)}>{showDone ? "Hide" : "Show"} {done.length} done</button>}
      {showDone && done.map((task) => <Row key={task.id} task={task} t={t} />)}
    </div>
  );
}

function Row({ task, t }: { task: Task; t: string }) {
  const overdue = task.dueDate && task.dueDate < t && isTaskOpen(task);
  return (
    <ContextMenu items={taskMenu(task)}>
      <div className="mod-task" data-done={task.status === "done" || undefined}>
        <TaskCheck checked={task.status === "done"} priority={task.priority} label={`Complete ${task.title}`} onToggle={() => toggleTaskDone(task.id)} />
        <span className="truncate">{task.title}</span>
        {task.dueDate && <span className="faint tabular mod-task-due" data-tone={overdue ? "danger" : undefined}>{formatDueDate(task.dueDate, t)}</span>}
      </div>
    </ContextMenu>
  );
}
