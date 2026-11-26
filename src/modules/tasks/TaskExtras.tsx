import { useMemo, useState } from "react";
import { Bell, BellOff, Clock, FolderKanban, Diamond, Pause, Play, Plus, Timer } from "lucide-react";
import { DropdownMenu, IconButton, TaskCheck, type MenuEntry } from "@/design/ui";
import { createTask, patchRecord, runningEntry, startTimer, stopTimer, toggleTaskDone, trackedMs, useData } from "@/data/store";
import { formatClock, formatDuration } from "@/domain/calendar";
import { isTaskOpen, type Task } from "@/domain/types";
import { setSelection } from "@/state/ui";
import { RepeatPicker } from "@/modules/calendar/RepeatPicker";
import { useNow } from "@/app/shell/TimerBadge";

/** Project, milestone, repeat, reminder and estimate rows for the task inspector. */
export function TaskPlanningRows({ task }: { task: Task }) {
  const projects = useData((s) => s.tables.projects);
  const milestones = useData((s) => s.tables.milestones);
  const project = task.projectId ? projects.get(task.projectId) : undefined;
  const milestone = task.milestoneId ? milestones.get(task.milestoneId) : undefined;
  const patch = (p: Partial<Task>, label: string) => patchRecord("tasks", task.id, p, label);

  const projectItems: MenuEntry[] = [
    { label: "No project", checked: !project, onSelect: () => patch({ projectId: null, milestoneId: null }, "Remove from project") },
    { type: "separator" },
    ...[...projects.values()]
      .filter((p) => !p.deletedAt && (p.status === "active" || p.status === "planned" || p.id === task.projectId))
      .map((p) => ({ label: p.name, checked: p.id === task.projectId, onSelect: () => patch({ projectId: p.id, milestoneId: null }, "Move to project") })),
  ];
  const projMilestones = [...milestones.values()].filter((m) => !m.deletedAt && m.projectId === task.projectId);

  const remindValue = task.remindAt ? toLocalInput(task.remindAt) : "";
  return (
    <>
      <div className="prop-row">
        <span>Project</span>
        <DropdownMenu
          trigger={
            <button className="prop-btn">
              {project ? <span className="ws-mark" style={{ background: project.color, width: 12, height: 12 }} /> : <FolderKanban strokeWidth={1.75} />}
              {project ? <span className="truncate">{project.name}</span> : <span className="placeholder">Add to project</span>}
            </button>
          }
          items={projectItems}
        />
      </div>
      {project && (
        <div className="prop-row">
          <span>Milestone</span>
          <DropdownMenu
            trigger={<button className="prop-btn"><Diamond strokeWidth={1.75} />{milestone ? milestone.name : <span className="placeholder">None</span>}</button>}
            items={[
              { label: "None", checked: !milestone, onSelect: () => patch({ milestoneId: null }, "Clear milestone") },
              ...projMilestones.map((m) => ({ label: m.name, checked: m.id === task.milestoneId, onSelect: () => patch({ milestoneId: m.id }, "Set milestone") })),
            ]}
          />
        </div>
      )}
      <div className="prop-row">
        <span>Repeat</span>
        <RepeatPicker value={task.recurrence} anchor={task.dueDate} onChange={(r) => patch({ recurrence: r, dueDate: r && !task.dueDate ? new Date().toISOString().slice(0, 10) : task.dueDate }, "Set repeat")} />
      </div>
      <div className="prop-row">
        <span>Reminder</span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {task.remindAt ? <Bell size={14} className="faint" /> : <BellOff size={14} className="faint" />}
          <input
            type="datetime-local"
            className="date-input"
            value={remindValue}
            aria-label="Reminder"
            onChange={(e) => patch({ remindAt: e.target.value ? new Date(e.target.value).getTime() : null }, "Set reminder")}
          />
        </span>
      </div>
      <div className="prop-row">
        <span>Estimate</span>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Clock size={14} className="faint" />
          <input
            type="number"
            min={0}
            step={5}
            className="date-input"
            style={{ width: 64 }}
            value={task.estimateMin ?? ""}
            placeholder="—"
            aria-label="Estimate in minutes"
            onChange={(e) => patch({ estimateMin: e.target.value ? Math.max(0, Number(e.target.value)) : null }, "Set estimate")}
          />
          <span className="faint">min</span>
        </span>
      </div>
    </>
  );
}

function toLocalInput(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function Subtasks({ task }: { task: Task }) {
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const [title, setTitle] = useState("");
  const subs = useMemo(() => [...tasks.values()].filter((t) => t.parentId === task.id && !t.deletedAt).sort((a, b) => a.createdAt - b.createdAt), [tasks, tv, task.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = subs.filter((s) => !isTaskOpen(s)).length;
  return (
    <div>
      <div className="inspector-label">Subtasks {subs.length > 0 && <span className="faint tabular">{done}/{subs.length}</span>}</div>
      {subs.map((s) => (
        <div key={s.id} className="subtask" data-done={!isTaskOpen(s)}>
          <TaskCheck checked={s.status === "done"} priority={s.priority} onToggle={() => toggleTaskDone(s.id)} label="Complete subtask" />
          <button className="truncate grow subtask-title" onClick={() => setSelection({ kind: "task", id: s.id })}>{s.title}</button>
        </div>
      ))}
      <div className="subtask">
        <Plus size={14} className="faint" />
        <input
          className="grow subtask-input"
          placeholder="Add subtask…"
          value={title}
          aria-label="Add subtask"
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && title.trim()) {
              createTask({ title: title.trim(), parentId: task.id, projectId: task.projectId ?? null, milestoneId: task.milestoneId ?? null });
              setTitle("");
            }
          }}
        />
      </div>
    </div>
  );
}

export function TaskTime({ task }: { task: Task }) {
  const ev = useData((s) => s.versions.timeEntries);
  const running = useData(() => runningEntry());
  const isRunning = running?.taskId === task.id;
  const now = useNow(isRunning);
  const total = useMemo(() => trackedMs((e) => e.taskId === task.id, now), [task.id, ev, now]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="task-time">
      <div className="inspector-label">Time</div>
      <div className="prop-row">
        <span>Tracked</span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Timer size={14} className="faint" />
          <span className="tabular">{isRunning ? formatClock(now - running!.start) : total ? formatDuration(total) : "—"}</span>
          {task.estimateMin ? <span className="faint tabular">of {formatDuration(task.estimateMin * 60_000)}</span> : null}
          <IconButton
            icon={isRunning ? Pause : Play}
            size="sm"
            label={isRunning ? "Stop timer" : "Start timer"}
            onClick={() => (isRunning ? stopTimer() : startTimer({ taskId: task.id }))}
          />
        </span>
      </div>
      {isRunning && total > now - running!.start && <div className="faint" style={{ fontSize: "var(--text-xs)" }}>{formatDuration(total)} in total</div>}
    </div>
  );
}
