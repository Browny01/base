import { useMemo, useState } from "react";
import { Bell, BellOff, Clock, FolderKanban, Diamond, GraduationCap, Link2, Pause, Play, Plus, Timer, User, X } from "lucide-react";
import { fuzzyFilter } from "@/domain/fuzzy";
import { toast } from "@/state/toasts";
import { DropdownMenu, IconButton, TaskCheck, type MenuEntry } from "@/design/ui";
import { addBlocker, createTask, patchRecord, removeBlocker, runningEntry, startTimer, stopTimer, toggleTaskDone, trackedMs, useData } from "@/data/store";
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
  const people = useData((s) => s.tables.people);
  const skills = useData((s) => s.tables.skills);
  const person = task.assigneeId ? people.get(task.assigneeId) : undefined;
  const skill = task.skillId ? skills.get(task.skillId) : undefined;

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
        <span>Person</span>
        <DropdownMenu
          trigger={<button className="prop-btn"><User strokeWidth={1.75} />{person && !person.deletedAt ? <span className="truncate">{person.name}</span> : <span className="placeholder">For or with someone</span>}</button>}
          items={[
            { label: "Nobody", checked: !task.assigneeId, onSelect: () => patch({ assigneeId: null }, "Clear person") },
            { type: "separator" },
            ...[...people.values()].filter((p) => !p.deletedAt && !p.archivedAt).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 200)
              .map((p) => ({ label: p.name, checked: p.id === task.assigneeId, onSelect: () => patch({ assigneeId: p.id }, "Set person") })),
          ]}
        />
      </div>
      {(skill || [...skills.values()].some((x) => !x.deletedAt)) && (
        <div className="prop-row">
          <span>Skill</span>
          <DropdownMenu
            trigger={<button className="prop-btn"><GraduationCap strokeWidth={1.75} />{skill && !skill.deletedAt ? <span className="truncate">{skill.name}</span> : <span className="placeholder">Practice for a skill</span>}</button>}
            items={[
              { label: "None", checked: !task.skillId, onSelect: () => patch({ skillId: null }, "Clear skill") },
              { type: "separator" },
              ...[...skills.values()].filter((x) => !x.deletedAt && !x.archivedAt).map((x) => ({ label: x.name, checked: x.id === task.skillId, onSelect: () => patch({ skillId: x.id }, "Set skill") })),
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

/** Start date: the task appears in Today from this date. */
export function StartDateRow({ task }: { task: Task }) {
  return (
    <div className="prop-row">
      <span>Start</span>
      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <input
          type="date"
          className="date-input"
          aria-label="Start date"
          value={task.startDate ?? ""}
          onChange={(e) => patchRecord("tasks", task.id, { startDate: e.target.value || null }, "Set start date")}
        />
      </span>
    </div>
  );
}

/** Blocked by / blocking, with a picker that refuses circular dependencies. */
export function Dependencies({ task }: { task: Task }) {
  const tasks = useData((s) => s.tables.tasks);
  useData((s) => s.versions.relations + s.versions.tasks);
  const [q, setQ] = useState("");
  const relations = useData((s) => s.tables.relations);
  const blockers: Task[] = [];
  const blocking: Task[] = [];
  for (const r of relations.values()) {
    if (r.kind !== "blocks" || r.deletedAt) continue;
    if (r.toId === task.id) { const t = tasks.get(r.fromId); if (t && !t.deletedAt) blockers.push(t); }
    if (r.fromId === task.id) { const t = tasks.get(r.toId); if (t && !t.deletedAt) blocking.push(t); }
  }
  const matches = q.trim()
    ? fuzzyFilter([...tasks.values()].filter((t) => !t.deletedAt && isTaskOpen(t) && t.id !== task.id && !blockers.some((b) => b.id === t.id)), q, (t) => t.title, 6).map((m) => m.item)
    : [];
  const add = (id: string) => {
    try {
      addBlocker(task.id, id);
      setQ("");
    } catch (err) {
      toast({ title: (err as Error).message, tone: "danger" });
    }
  };
  const row = (t: Task, onRemove: () => void) => (
    <div key={t.id} className="subtask" data-done={!isTaskOpen(t)}>
      <TaskCheck checked={t.status === "done"} priority={t.priority} onToggle={() => toggleTaskDone(t.id)} label="Complete task" />
      <button className="truncate grow subtask-title" onClick={() => setSelection({ kind: "task", id: t.id })}>{t.title}</button>
      <IconButton icon={X} size="sm" label="Remove dependency" onClick={onRemove} />
    </div>
  );
  return (
    <div>
      <div className="inspector-label">Blocked by {blockers.filter(isTaskOpen).length > 0 && <span className="chip" data-tone="danger">Blocked</span>}</div>
      {blockers.map((b) => row(b, () => removeBlocker(task.id, b.id)))}
      <div className="subtask dep-picker">
        <Link2 size={14} className="faint" />
        <input className="grow subtask-input" placeholder="Add a blocking task…" value={q} aria-label="Add blocking task"
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && matches[0] && add(matches[0].id)} />
      </div>
      {matches.length > 0 && (
        <div className="dep-matches">
          {matches.map((m) => <button key={m.id} className="menu-item" style={{ width: "100%" }} onClick={() => add(m.id)}>{m.title}</button>)}
        </div>
      )}
      {blocking.length > 0 && (
        <>
          <div className="inspector-label" style={{ marginTop: 10 }}>Blocking</div>
          {blocking.map((b) => row(b, () => removeBlocker(b.id, task.id)))}
        </>
      )}
    </div>
  );
}
