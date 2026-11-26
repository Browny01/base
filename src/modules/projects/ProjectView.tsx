import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Diamond, FilePlus, FileText, FolderKanban, Layers, MoreHorizontal, Plus, Timer, Trash2 } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton, Kbd, PriorityIcon, TaskCheck } from "@/design/ui";
import {
  createMilestone, createPage, createTask, patchRecord, projectProgress, softDelete, toggleTaskDone, trackedMs, useData,
} from "@/data/store";
import { addDays, formatDueDate, formatRelativeTime, parseLocalDate, today, toLocalDate } from "@/domain/dates";
import { ActivityList } from "@/app/shell/ActivityList";
import { formatDuration } from "@/domain/calendar";
import { PRIORITY_LABEL, PROJECT_STATUS_LABEL, isTaskOpen, type Id, type Milestone, type Priority, type Task } from "@/domain/types";
import { navigate, setSelection, useUi } from "@/state/ui";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { pageTitle } from "@/app/routeMeta";
import type { ProjectTab } from "@/app/routes";
import { BlockEditor } from "@/modules/pages/editor/BlockEditor";
import { TaskRow } from "@/modules/tasks/TaskRow";
import { useTaskListKeys } from "@/modules/tasks/useTaskListKeys";
import { ProgressBar, STATUS_ICON, statusMenu } from "./projectUi";
import { areaMenu, deleteProject } from "./ProjectsList";

const TABS: Array<{ id: ProjectTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "tasks", label: "Tasks" },
  { id: "docs", label: "Documents" },
  { id: "timeline", label: "Timeline" },
];

const COLORS = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

export default function ProjectView({ id, tab, scrollKey }: { id: string; tab: ProjectTab; scrollKey: string }) {
  const project = useData((s) => s.tables.projects.get(id));
  const areas = useData((s) => s.tables.areas);
  useData((s) => s.versions.areas);
  const tv = useData((s) => s.versions.tasks);
  const ev = useData((s) => s.versions.timeEntries);
  const progress = useMemo(() => projectProgress(id), [id, tv]); // eslint-disable-line react-hooks/exhaustive-deps
  const tracked = useMemo(() => trackedMs((e) => e.projectId === id), [id, ev]); // eslint-disable-line react-hooks/exhaustive-deps
  const [name, setName] = useState(project?.name ?? "");
  useEffect(() => setName(project?.name ?? ""), [project?.name]);

  if (!project || project.deletedAt) {
    return (
      <>
        <PaneHeader title="Project" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={FolderKanban} title="Project not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "projects" })}>All projects</Button>}>
            It may have been deleted.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  const StatusIcon = STATUS_ICON[project.status];
  const patch = (p: Parameters<typeof patchRecord<"projects">>[2], label: string) => patchRecord("projects", id, p, label);

  return (
    <>
      <PaneHeader
        actions={
          <DropdownMenu
            align="end"
            trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
            items={[
              { type: "label", label: "Colour" },
              ...COLORS.map((c) => ({ label: c, checked: project.color === c, onSelect: () => patch({ color: c }, "Set colour") })),
              { type: "separator" },
              { label: "Delete project", icon: Trash2, danger: true, onSelect: () => (deleteProject(project), navigate({ kind: "projects" })) },
            ]}
          />
        }
      />
      <div className="project-head">
        <input
          className="project-title"
          value={name}
          aria-label="Project name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== project.name && patch({ name: name.trim() }, "Rename project")}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <div className="project-props">
          <DropdownMenu trigger={<button className="prop-btn"><StatusIcon strokeWidth={1.75} />{PROJECT_STATUS_LABEL[project.status]}</button>} items={statusMenu(id, project.status)} />
          <DropdownMenu
            trigger={<button className="prop-btn"><PriorityIcon level={project.priority} />{project.priority ? PRIORITY_LABEL[project.priority] : <span className="placeholder">Priority</span>}</button>}
            items={([1, 2, 3, 4, 0] as Priority[]).map((p) => ({ label: PRIORITY_LABEL[p], checked: p === project.priority, onSelect: () => patch({ priority: p }, "Set priority") }))}
          />
          <DropdownMenu
            trigger={<button className="prop-btn"><Layers strokeWidth={1.75} />{(project.areaId && areas.get(project.areaId)?.name) || <span className="placeholder">Area</span>}</button>}
            items={areaMenu(project)}
          />
          <label className="prop-btn">
            <span className="faint">Start</span>
            <input type="date" className="date-input" value={project.startDate ?? ""} onChange={(e) => patch({ startDate: e.target.value || null }, "Set start date")} aria-label="Start date" />
          </label>
          <label className="prop-btn">
            <span className="faint">Target</span>
            <input type="date" className="date-input" value={project.targetDate ?? ""} onChange={(e) => patch({ targetDate: e.target.value || null }, "Set target date")} aria-label="Target date" />
          </label>
          <span className="project-progress">
            <ProgressBar ratio={progress.ratio} color={project.color} />
            <span className="tabular">{Math.round(progress.ratio * 100)}%</span>
            <span className="faint tabular">{progress.done}/{progress.total} tasks</span>
          </span>
          {tracked > 0 && <span className="chip"><Timer strokeWidth={1.75} /> {formatDuration(tracked)}</span>}
        </div>
      </div>
      <div className="view-toolbar" role="tablist" aria-label="Project sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === tab} className="view-tab" onClick={() => navigate({ kind: "project", id, tab: t.id })}>
            {t.label}
          </button>
        ))}
      </div>
      <PaneBody scrollKey={scrollKey}>
        {tab === "overview" && <Overview projectId={id} briefPageId={project.briefPageId} color={project.color} />}
        {tab === "tasks" && <ProjectTasks projectId={id} />}
        {tab === "docs" && <ProjectDocs projectId={id} briefPageId={project.briefPageId} />}
        {tab === "timeline" && <Timeline projectId={id} />}
      </PaneBody>
    </>
  );
}

// ---------------------------------------------------------------------------

function useMilestones(projectId: Id) {
  const ms = useData((s) => s.tables.milestones);
  const v = useData((s) => s.versions.milestones);
  return useMemo(
    () => [...ms.values()].filter((m) => m.projectId === projectId && !m.deletedAt).sort((a, b) => (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999") || a.sortKey - b.sortKey),
    [ms, v, projectId], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

function Overview({ projectId, briefPageId, color }: { projectId: Id; briefPageId: Id | null; color: string }) {
  const milestones = useMilestones(projectId);
  const brief = useData((s) => (briefPageId ? s.tables.pages.get(briefPageId) : undefined));
  return (
    <div className="project-overview">
      <section className="project-brief">
        {brief && !brief.deletedAt ? (
          <BlockEditor pageId={brief.id} />
        ) : (
          <div className="faint" style={{ fontSize: "var(--text-sm)" }}>This project has no brief.</div>
        )}
      </section>
      <aside className="project-side">
        <Milestones projectId={projectId} milestones={milestones} color={color} />
        <ProjectActivity projectId={projectId} />
      </aside>
    </div>
  );
}

function Milestones({ projectId, milestones, color }: { projectId: Id; milestones: Milestone[]; color: string }) {
  const tv = useData((s) => s.versions.tasks);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const add = () => {
    if (!name.trim()) return;
    createMilestone(projectId, name.trim(), date || null);
    setName("");
    setDate("");
  };
  const t = today();
  return (
    <div>
      <div className="inspector-label">Milestones</div>
      <ol className="milestones">
        {milestones.map((m) => {
          const p = projectProgress(projectId, m.id);
          void tv;
          const done = !!m.completedAt;
          return (
            <li key={m.id} className="milestone" data-done={done}>
              <button
                className="milestone-mark"
                aria-label={done ? "Reopen milestone" : "Complete milestone"}
                onClick={() => patchRecord("milestones", m.id, { completedAt: done ? null : Date.now() }, done ? "Reopen milestone" : "Complete milestone")}
                style={{ color: done ? color : undefined }}
              >
                <Diamond size={13} strokeWidth={2} fill={done ? "currentColor" : "none"} />
              </button>
              <div className="grow">
                <div className="milestone-name">{m.name}</div>
                <div className="milestone-meta faint">
                  {m.targetDate ? <span data-tone={!done && m.targetDate < t ? "danger" : undefined}>{formatDueDate(m.targetDate, t)}</span> : "No date"}
                  {p.total > 0 && <> · {p.done}/{p.total}</>}
                </div>
                {p.total > 0 && <ProgressBar ratio={p.ratio} color={color} />}
              </div>
              <IconButton icon={Trash2} size="sm" label="Delete milestone" className="milestone-del" onClick={() => softDelete("milestones", [m.id], "Delete milestone")} />
            </li>
          );
        })}
      </ol>
      <div className="milestone-add">
        <input className="input" placeholder="Add milestone…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} aria-label="Milestone name" />
        <input type="date" className="input" style={{ width: 140 }} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Milestone date" />
        <IconButton icon={Plus} label="Add milestone" onClick={add} />
      </div>
    </div>
  );
}

function ProjectTasks({ projectId }: { projectId: Id }) {
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const milestones = useMilestones(projectId);
  const selection = useUi((s) => (s.selection?.kind === "task" ? s.selection.id : null));
  const [editing, setEditing] = useState<Id | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [keep, setKeep] = useState<Set<Id>>(() => new Set());
  const { focused } = usePane();
  const [composeFor, setComposeFor] = useState<Id | "none" | null>(null);

  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => {
      e.preventDefault();
      setComposeFor("none");
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused]);

  const { groups, doneCount } = useMemo(() => {
    const all = [...tasks.values()].filter((t) => !t.deletedAt && t.projectId === projectId && !t.parentId);
    const visible = all.filter((t) => isTaskOpen(t) || keep.has(t.id) || showDone);
    const sort = (a: Task, b: Task) => (a.priority || 9) - (b.priority || 9) || a.sortKey - b.sortKey;
    const groups: Array<{ key: string; label: string; milestoneId: Id | null; items: Task[] }> = [
      { key: "none", label: "No milestone", milestoneId: null, items: visible.filter((t) => !t.milestoneId || !milestones.some((m) => m.id === t.milestoneId)).sort(sort) },
      ...milestones.map((m) => ({ key: m.id, label: m.name, milestoneId: m.id, items: visible.filter((t) => t.milestoneId === m.id).sort(sort) })),
    ];
    return { groups, doneCount: all.filter((t) => !isTaskOpen(t)).length };
  }, [tasks, tv, projectId, milestones, keep, showDone]); // eslint-disable-line react-hooks/exhaustive-deps

  const onToggle = useCallback((id: Id) => {
    setKeep((k) => new Set(k).add(id));
    toggleTaskDone(id);
  }, []);
  const onSelect = useCallback((id: Id) => setSelection({ kind: "task", id }), []);
  const orderedIds = useMemo(() => groups.flatMap((g) => g.items.map((t) => t.id)), [groups]);
  useTaskListKeys(orderedIds, { active: focused && composeFor === null, onToggle, onEdit: setEditing });

  return (
    <div className="project-tasks" role="listbox" aria-label="Project tasks">
      {groups.map((g) => (
        <section key={g.key}>
          {(g.milestoneId || milestones.length > 0) && (
            <div className="list-group-head" style={{ height: 34 }}>
              {g.milestoneId && <Diamond size={12} strokeWidth={2} />}
              <span>{g.label}</span>
              <span className="faint tabular">{g.items.length}</span>
              <button className="home-more" onClick={() => setComposeFor(g.milestoneId ?? "none")}><Plus size={12} /> Add</button>
            </div>
          )}
          {composeFor === (g.milestoneId ?? "none") && (
            <InlineTaskComposer
              onSubmit={(title) => createTask({ title, projectId, milestoneId: g.milestoneId })}
              onClose={() => setComposeFor(null)}
            />
          )}
          {g.items.map((t) => (
            <TaskRow key={t.id} id={t.id} selected={selection === t.id} editing={editing === t.id} onSelect={onSelect} onToggle={onToggle} onEdit={setEditing} hideProject />
          ))}
          {!g.items.length && composeFor !== (g.milestoneId ?? "none") && !g.milestoneId && (
            <button className="project-empty-add" onClick={() => setComposeFor("none")}><Plus size={13} /> Add a task <Kbd keys="c" /></button>
          )}
        </section>
      ))}
      {doneCount > 0 && (
        <button className="home-overflow" style={{ margin: "12px 20px" }} onClick={() => setShowDone((v) => !v)}>
          {showDone ? "Hide" : "Show"} {doneCount} completed
        </button>
      )}
    </div>
  );
}

export function InlineTaskComposer({ onSubmit, onClose, placeholder = "Task title" }: { onSubmit: (title: string) => void; onClose: () => void; placeholder?: string }) {
  const [title, setTitle] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="composer" style={{ background: "transparent", borderBottom: 0 }}>
      <span className="check" aria-hidden />
      <input
        ref={ref}
        className="composer-input"
        placeholder={placeholder}
        aria-label="New task title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && title.trim() && !e.nativeEvent.isComposing) {
            onSubmit(title.trim());
            setTitle("");
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !title.trim() && onClose()}
      />
      <span className="composer-hint"><Kbd keys="enter" /> save · <Kbd keys="escape" /> close</span>
    </div>
  );
}

function ProjectDocs({ projectId, briefPageId }: { projectId: Id; briefPageId: Id | null }) {
  const pages = useData((s) => s.tables.pages);
  const pv = useData((s) => s.versions.pages);
  const docs = useMemo(
    () => [...pages.values()].filter((p) => p.projectId === projectId && !p.deletedAt).sort((a, b) => (a.id === briefPageId ? -1 : b.id === briefPageId ? 1 : b.updatedAt - a.updatedAt)),
    [pages, pv, projectId, briefPageId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <div className="trash-list">
      <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 0 8px" }}>
        <Button size="sm" onClick={() => navigate({ kind: "page", id: createPage({ projectId }).id })}><FilePlus strokeWidth={1.75} /> New document</Button>
      </div>
      {docs.map((p) => (
        <button key={p.id} className="trash-row trash-row-link" onClick={(e) => navigate({ kind: "page", id: p.id }, { newTab: e.metaKey || e.ctrlKey })}>
          <FileText strokeWidth={1.75} />
          <span className="truncate grow">{pageTitle(p.title)}</span>
          {p.id === briefPageId && <span className="chip">Brief</span>}
          <span className="faint tag-snippet truncate">{p.content.slice(0, 80)}</span>
        </button>
      ))}
    </div>
  );
}

/** Milestones and dated tasks on a day axis, with today and the project's start/target marked. */
function Timeline({ projectId }: { projectId: Id }) {
  const project = useData((s) => s.tables.projects.get(projectId))!;
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const milestones = useMilestones(projectId);
  const dated = useMemo(
    () => [...tasks.values()].filter((t) => !t.deletedAt && t.projectId === projectId && (t.dueDate || t.startDate)).sort((a, b) => (a.startDate ?? a.dueDate!).localeCompare(b.startDate ?? b.dueDate!)),
    [tasks, tv, projectId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const t0 = today();
  const dates = [t0, project.startDate, project.targetDate, ...milestones.map((m) => m.targetDate), ...dated.flatMap((t) => [t.startDate, t.dueDate])].filter(Boolean) as string[];
  if (dates.length <= 1 && !milestones.length && !dated.length) {
    return <EmptyState icon={Diamond} title="Nothing to plot yet">Give the project dates, or add milestones and tasks with due dates.</EmptyState>;
  }
  const min = addDays(dates.reduce((a, b) => (a < b ? a : b)), -3);
  const max = addDays(dates.reduce((a, b) => (a > b ? a : b)), 7);
  const days = Math.round((parseLocalDate(max).getTime() - parseLocalDate(min).getTime()) / 86_400_000) + 1;
  const DAY = days > 120 ? 8 : days > 60 ? 14 : 28;
  const x = (d: string) => Math.round((parseLocalDate(d).getTime() - parseLocalDate(min).getTime()) / 86_400_000) * DAY;
  const months: Array<{ label: string; left: number }> = [];
  for (let i = 0; i < days; i++) {
    const d = parseLocalDate(addDays(min, i));
    if (d.getDate() === 1 || i === 0) months.push({ label: d.toLocaleDateString(undefined, { month: "short", year: d.getMonth() === 0 || i === 0 ? "numeric" : undefined }), left: i * DAY });
  }
  const weeks = Array.from({ length: Math.ceil(days / 7) }, (_, i) => i * 7 * DAY);
  return (
    <div className="timeline">
      <div className="timeline-canvas" style={{ width: days * DAY + 220 }}>
        <div className="timeline-labels" />
        <div className="timeline-grid" style={{ width: days * DAY }}>
          {weeks.map((l) => <span key={l} className="timeline-week" style={{ left: l }} />)}
          {months.map((m) => <span key={m.left} className="timeline-month" style={{ left: m.left }}>{m.label}</span>)}
          {project.startDate && project.targetDate && (
            <span className="timeline-span" style={{ left: x(project.startDate), width: x(project.targetDate) - x(project.startDate) + DAY, background: project.color }} />
          )}
          <span className="timeline-today" style={{ left: x(t0) + DAY / 2 }} title="Today" />
        </div>
        <div className="timeline-rows">
          {milestones.map((m) => (
            <div key={m.id} className="timeline-row">
              <span className="timeline-label truncate"><Diamond size={11} strokeWidth={2} /> {m.name}</span>
              {m.targetDate && (
                <span className="timeline-diamond" style={{ left: 220 + x(m.targetDate) + DAY / 2, color: project.color }} title={`${m.name} · ${formatDueDate(m.targetDate, t0)}`}>
                  <Diamond size={14} strokeWidth={2} fill={m.completedAt ? "currentColor" : "var(--bg-content)"} />
                </span>
              )}
            </div>
          ))}
          {dated.map((t) => {
            const s = t.startDate ?? t.dueDate!;
            const e = t.dueDate ?? t.startDate!;
            const done = !isTaskOpen(t);
            return (
              <div key={t.id} className="timeline-row" onClick={() => setSelection({ kind: "task", id: t.id })}>
                <span className="timeline-label truncate">
                  <TaskCheck checked={t.status === "done"} priority={t.priority} onToggle={() => toggleTaskDone(t.id)} label="Toggle task" />
                  <span className="truncate" data-done={done}>{t.title}</span>
                </span>
                <span
                  className="timeline-bar"
                  data-done={done}
                  style={{ left: 220 + x(s) + 2, width: Math.max(DAY - 4, x(e) - x(s) + DAY - 4), background: project.color }}
                  title={`${t.title} · ${formatDueDate(e, t0)}`}
                />
              </div>
            );
          })}
        </div>
      </div>
      <p className="faint" style={{ fontSize: "var(--text-xs)", padding: "8px 20px" }}>
        Range {formatDueDate(min, t0)} – {formatDueDate(max, t0)} · {toLocalDate(new Date()) === t0 ? "line marks today" : ""}
      </p>
    </div>
  );
}

/** Recently completed work in the project plus edits to the project itself. */
function ProjectActivity({ projectId }: { projectId: Id }) {
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const project = useData((s) => s.tables.projects.get(projectId));
  const done = useMemo(
    () => [...tasks.values()].filter((t) => t.projectId === projectId && !t.deletedAt && t.status === "done" && t.completedAt && Date.now() - t.completedAt < 14 * 86_400_000)
      .sort((a, b) => b.completedAt! - a.completedAt!).slice(0, 8),
    [tasks, tv, projectId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <div style={{ marginTop: 24 }}>
      <div className="inspector-label">Completed in the last 2 weeks</div>
      {done.length ? done.map((t) => (
        <div key={t.id} className="activity-done">
          <span className="truncate">✓ {t.title}</span>
          <span className="faint">{formatRelativeTime(t.completedAt!)}</span>
        </div>
      )) : <div className="faint" style={{ fontSize: "var(--text-xs)" }}>Nothing yet.</div>}
      <div className="inspector-label" style={{ marginTop: 16 }}>Project history</div>
      {project && <ActivityList entityId={projectId} updatedAt={project.updatedAt} />}
    </div>
  );
}
