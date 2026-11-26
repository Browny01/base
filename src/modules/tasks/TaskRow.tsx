import { memo, useEffect, useRef, useState } from "react";
import { Ban, Bell, ListTree, Moon, Repeat } from "lucide-react";
import { ContextMenu, PriorityIcon, TaskCheck } from "@/design/ui";
import { useData, patchRecord, subtaskStats, dependencyIndex } from "@/data/store";
import { formatDueDate, today } from "@/domain/dates";
import type { Id } from "@/domain/types";
import { taskMenu } from "./taskActions";

interface Props {
  id: Id;
  selected: boolean;
  editing: boolean;
  onSelect: (id: Id, e?: React.MouseEvent) => void;
  onToggle: (id: Id) => void;
  onEdit: (id: Id | null) => void;
  style?: React.CSSProperties;
  index?: number;
  /** Inside a project's own list the project chip is redundant. */
  hideProject?: boolean;
}

/** One task row. Subscribes to its own record only, so edits re-render one row. */
export const TaskRow = memo(function TaskRow({ id, selected, editing, onSelect, onToggle, onEdit, style, index, hideProject }: Props) {
  const task = useData((s) => s.tables.tasks.get(id));
  if (!task) return null;
  const done = task.status === "done" || task.status === "cancelled";
  const t = today();
  const overdue = !done && task.dueDate && task.dueDate < t;
  return (
    <ContextMenu items={() => taskMenu(task)}>
      <div
        role="option"
        aria-selected={selected}
        data-index={index}
        data-task-id={id}
        className="task-row"
        data-done={done}
        style={style}
        onClick={(e) => onSelect(id, e)}
        onDoubleClick={() => onEdit(id)}
        onContextMenu={() => onSelect(id)}
      >
        <TaskCheck checked={done} status={task.status} priority={task.priority} onToggle={() => onToggle(id)} label={done ? "Reopen task" : "Complete task"} />
        <PriorityIcon level={task.priority} />
        {editing ? (
          <TitleEditor
            initial={task.title}
            onDone={(title) => {
              if (title !== null && title.trim() && title !== task.title) patchRecord("tasks", id, { title: title.trim() }, "Rename task");
              onEdit(null);
            }}
          />
        ) : (
          <span className="task-title truncate">{task.title}</span>
        )}
        <span className="task-meta">
          <TaskRowExtras id={id} projectId={hideProject ? null : (task.projectId ?? null)} recurring={!!task.recurrence} reminder={!!task.remindAt && task.remindAt > Date.now()} />
          {task.status === "in_progress" && <span className="chip" data-tone="accent">In progress</span>}
          {task.status === "waiting" && <span className="chip">Waiting</span>}
          {task.someday && !done && (
            <span className="chip"><Moon strokeWidth={1.75} /> Someday</span>
          )}
          {task.dueDate && (
            <span className="chip tabular" data-tone={overdue ? "danger" : task.dueDate === t ? "accent" : undefined}>
              {formatDueDate(task.dueDate, t)}
            </span>
          )}
        </span>
      </div>
    </ContextMenu>
  );
});

function TitleEditor({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (val: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(val);
  };
  return (
    <input
      ref={ref}
      className="task-title-input"
      value={v}
      aria-label="Task title"
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(v);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={() => finish(v)}
    />
  );
}

/** Project dot, repeat/reminder icons and subtask progress. Subscribes narrowly. */
function TaskRowExtras({ id, projectId, recurring, reminder }: { id: Id; projectId: Id | null; recurring: boolean; reminder: boolean }) {
  const project = useData((s) => (projectId ? s.tables.projects.get(projectId) : undefined));
  const stats = useData(() => subtaskStats().get(id));
  const blocked = useData(() => (dependencyIndex().blockedBy.get(id)?.length ?? 0) > 0);
  const sub = stats ? `${stats.done}/${stats.total}` : "";
  return (
    <>
      {blocked && <span className="chip" data-tone="danger"><Ban strokeWidth={1.75} /> Blocked</span>}
      {recurring && <Repeat size={12} className="faint" aria-label="Repeats" />}
      {reminder && <Bell size={12} className="faint" aria-label="Reminder set" />}
      {sub && <span className="chip tabular"><ListTree strokeWidth={1.75} /> {sub}</span>}
      {project && !project.deletedAt && (
        <span className="chip task-project"><span className="tag-dot" style={{ background: project.color }} />{project.name}</span>
      )}
    </>
  );
}
