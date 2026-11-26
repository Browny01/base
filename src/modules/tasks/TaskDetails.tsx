import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { DropdownMenu, PriorityIcon, Switch, TaskCheck, IconButton } from "@/design/ui";
import { patchRecord, toggleTaskDone, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import { PRIORITY_LABEL, STATUS_LABEL, type Id, type Priority, type TaskStatus } from "@/domain/types";
import { STATUS_ICON, setPriority, setStatus } from "./taskActions";
import { ActivityList } from "@/app/shell/ActivityList";
import { Dependencies, StartDateRow, Subtasks, TaskPlanningRows, TaskTime } from "./TaskExtras";

/** Inspector panel for a task. Edits commit on blur so each is one undo step. */
export function TaskDetails({ id }: { id: Id }) {
  const task = useData((s) => s.tables.tasks.get(id));
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const notesRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setTitle(task?.title ?? ""), [task?.title]);
  useEffect(() => setNotes(task?.notes ?? ""), [task?.notes]);

  if (!task || task.deletedAt) return <div className="muted" style={{ fontSize: "var(--text-sm)" }}>This task no longer exists.</div>;
  const StatusIcon = STATUS_ICON[task.status];
  const commitTitle = () => title.trim() && title !== task.title && patchRecord("tasks", id, { title: title.trim() }, "Rename task");
  const commitNotes = () => notes !== task.notes && patchRecord("tasks", id, { notes }, "Edit notes");

  return (
    <>
      <div className="inspector-section" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <span style={{ paddingTop: 5 }}>
          <TaskCheck checked={task.status === "done"} priority={task.priority} status={task.status} onToggle={() => toggleTaskDone(id)} label="Complete task" />
        </span>
        <textarea
          className="inspector-title"
          rows={1}
          value={title}
          aria-label="Task title"
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, ""))}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitTitle();
              notesRef.current?.focus();
            }
          }}
          style={{ fieldSizing: "content" } as React.CSSProperties}
        />
      </div>
      <div className="inspector-section">
        <div className="prop-row">
          <span>Status</span>
          <DropdownMenu
            trigger={<button className="prop-btn"><StatusIcon strokeWidth={1.75} />{STATUS_LABEL[task.status]}</button>}
            items={(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => ({
              label: STATUS_LABEL[s],
              icon: STATUS_ICON[s],
              checked: s === task.status,
              onSelect: () => setStatus(id, s),
            }))}
          />
        </div>
        <div className="prop-row">
          <span>Priority</span>
          <DropdownMenu
            trigger={<button className="prop-btn"><PriorityIcon level={task.priority} />{task.priority ? PRIORITY_LABEL[task.priority] : <span className="placeholder">Set priority</span>}</button>}
            items={([1, 2, 3, 4, 0] as Priority[]).map((p) => ({
              label: PRIORITY_LABEL[p],
              hint: String(p),
              checked: p === task.priority,
              onSelect: () => setPriority(id, p),
            }))}
          />
        </div>
        <div className="prop-row">
          <span>Due</span>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="date"
              className="date-input"
              aria-label="Due date"
              value={task.dueDate ?? ""}
              onChange={(e) => patchRecord("tasks", id, { dueDate: e.target.value || null, someday: e.target.value ? false : task.someday }, "Set due date")}
            />
            {task.dueDate && <IconButton icon={X} size="sm" label="Clear due date" onClick={() => patchRecord("tasks", id, { dueDate: null }, "Clear due date")} />}
          </span>
        </div>
        <div className="prop-row">
          <span>Someday</span>
          <Switch checked={task.someday} label="Someday" onChange={(v) => patchRecord("tasks", id, { someday: v, dueDate: v ? null : task.dueDate }, "Toggle someday")} />
        </div>
        <StartDateRow task={task} />
        <TaskPlanningRows task={task} />
      </div>
      <div className="inspector-section">
        <div className="inspector-label">Notes</div>
        <textarea
          ref={notesRef}
          className="inspector-notes"
          placeholder="Add notes…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={commitNotes}
          aria-label="Task notes"
          style={{ fieldSizing: "content" } as React.CSSProperties}
        />
      </div>
      <div className="inspector-section">
        <Subtasks task={task} />
      </div>
      <div className="inspector-section">
        <Dependencies task={task} />
      </div>
      <div className="inspector-section">
        <TaskTime task={task} />
      </div>
      <div className="inspector-section">
        <div className="prop-row"><span>Created</span><span>{formatRelativeTime(task.createdAt)}</span></div>
        {task.completedAt && <div className="prop-row"><span>Completed</span><span>{formatRelativeTime(task.completedAt)}</span></div>}
      </div>
      <div className="inspector-section">
        <div className="inspector-label">History</div>
        <ActivityList entityId={id} updatedAt={task.updatedAt} />
      </div>
    </>
  );
}
