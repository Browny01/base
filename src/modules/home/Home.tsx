import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowRight, ArrowUp, Diamond, GripVertical, Target, FileText, Inbox, LayoutGrid, Maximize2, Minimize2, NotebookPen, Pin, Plus, Sun, Timer, X, Zap,
} from "lucide-react";
import {
  useData, createCapture, toggleTaskDone, setHomeLayout, projectProgress, trackedMs, dailyNoteFor, getOrCreateDailyNote, runningEntry, startFocus,
} from "@/data/store";
import { addDays, formatDueDate, formatLongDate, formatRelativeTime, greeting, parseLocalDate, today } from "@/domain/dates";
import { atTime, formatDuration, formatTime, startOfWeek } from "@/domain/calendar";
import { isTaskOpen, type HomeWidget, type Id } from "@/domain/types";
import { navigate, setSelection, useUi } from "@/state/ui";
import { Button, DropdownMenu, IconButton, Kbd } from "@/design/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { pageTitle } from "@/app/routeMeta";
import { TaskRow } from "../tasks/TaskRow";
import { occurrences } from "../calendar/events";
import { ProjectRing } from "../projects/ProjectRing";
import { ProgressBar } from "../projects/projectUi";
import { useNow } from "@/app/shell/TimerBadge";
import { goalIndex, habitStatsIndex, reviewSummary, getOrCreateDailyNote as dailyNote, patchRecord } from "@/data/store";
import { promptFor, DEFAULT_PROMPTS, MOOD_LABELS, ENERGY_LABELS, periodOf } from "@/domain/journal";
import { levelRank } from "@/domain/goals";
import { describeTarget } from "@/domain/habits";
import { HabitCheck, streakLabel } from "../habits/habitUi";
import { Ring, pctLabel } from "../goals/goalUi";
import { Scale } from "../journal/JournalBar";
import { newEntry, openReview } from "../journal/journalActions";
import { financeIndex, financeSettings, learningIndex } from "@/data/store";
import { cashFlow, spendingByCategory, monthOf } from "@/domain/finance";
import { formatMoney } from "@/domain/money";
import { itemRatio, prioritiseSkills } from "@/domain/learning";
import { Avatar } from "../people/peopleUi";
import { LevelDots } from "../learning/learningUi";

// ---------------------------------------------------------------------------
// Registry and presets

interface WidgetDef {
  type: string;
  title: string;
  render: () => ReactNode;
}

const WIDGETS: WidgetDef[] = [
  { type: "today", title: "Today", render: () => <TodayWidget /> },
  { type: "agenda", title: "Agenda", render: () => <AgendaWidget /> },
  { type: "inbox", title: "Inbox", render: () => <InboxWidget /> },
  { type: "daily", title: "Today's note", render: () => <DailyWidget /> },
  { type: "deadlines", title: "Upcoming deadlines", render: () => <DeadlinesWidget /> },
  { type: "projects", title: "Active projects", render: () => <ProjectsWidget /> },
  { type: "time", title: "Time tracked", render: () => <TimeWidget /> },
  { type: "week", title: "This week", render: () => <WeekWidget /> },
  { type: "pinned", title: "Pinned", render: () => <PinnedWidget /> },
  { type: "recent", title: "Recently edited", render: () => <RecentWidget /> },
  { type: "focus", title: "Focus", render: () => <FocusWidget /> },
  { type: "habits", title: "Habits", render: () => <HabitsWidget /> },
  { type: "goals", title: "Goal progress", render: () => <GoalsWidget /> },
  { type: "journal", title: "Journal", render: () => <JournalWidget /> },
  { type: "review", title: "Weekly review", render: () => <ReviewWidget /> },
  { type: "followups", title: "Follow-ups", render: () => <FollowUpsWidget /> },
  { type: "learning", title: "Learning", render: () => <LearningWidget /> },
  { type: "money", title: "Money this month", render: () => <MoneyWidget /> },
];
const widgetDef = (t: string) => WIDGETS.find((w) => w.type === t);

const w = (type: string, span: 1 | 2 = 1): HomeWidget => ({ id: type, type, span });
export const PRESETS: Record<string, { label: string; widgets: HomeWidget[] }> = {
  today: { label: "Today", widgets: [w("today"), w("agenda"), w("inbox"), w("daily"), w("deadlines", 2)] },
  personal: { label: "Personal", widgets: [w("today"), w("habits"), w("journal"), w("goals"), w("learning"), w("pinned"), w("recent")] },
  business: { label: "Business", widgets: [w("projects", 2), w("deadlines"), w("agenda"), w("followups"), w("money"), w("today"), w("time")] },
  weekly: { label: "Weekly review", widgets: [w("review", 2), w("week", 2), w("goals"), w("habits"), w("projects"), w("time")] },
};

function useLayout() {
  const home = useData((s) => s.workspaces.find((x) => x.id === s.activeWorkspaceId)?.home);
  return home ?? { preset: "today", widgets: PRESETS.today!.widgets };
}

// ---------------------------------------------------------------------------

export function HomeView({ scrollKey }: { scrollKey: string }) {
  const layout = useLayout();
  const [editing, setEditing] = useState(false);
  const [capture, setCapture] = useState("");
  const counts = useHeroCounts();

  const save = (widgets: HomeWidget[], preset = "custom") => void setHomeLayout(preset, widgets);
  const move = (i: number, d: -1 | 1) => {
    const next = [...layout.widgets];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    save(next);
  };
  const missing = WIDGETS.filter((d) => !layout.widgets.some((x) => x.type === d.type));
  const [dragId, setDragId] = useState<string | null>(null);
  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const next = layout.widgets.filter((x) => x.id !== dragId);
    const at = next.findIndex((x) => x.id === targetId);
    next.splice(at, 0, layout.widgets.find((x) => x.id === dragId)!);
    save(next);
    setDragId(null);
  };

  const submitCapture = () => {
    const text = capture.trim();
    if (!text) return;
    createCapture(text, /^https?:\/\/\S+$/.test(text) ? "link" : "note");
    setCapture("");
    toast({ title: "Captured to Inbox", duration: 2500 });
  };

  return (
    <>
      <PaneHeader
        actions={
          <>
            <DropdownMenu
              align="end"
              trigger={<Button size="sm"><LayoutGrid strokeWidth={1.75} /> {PRESETS[layout.preset]?.label ?? "Custom"}</Button>}
              items={[
                { type: "label", label: "Layout preset" },
                ...Object.entries(PRESETS).map(([id, p]) => ({ label: p.label, checked: layout.preset === id, onSelect: () => save(p.widgets, id) })),
                { label: "Custom", checked: !PRESETS[layout.preset], disabled: true, onSelect: () => {} },
              ]}
            />
            <Button size="sm" variant={editing ? "primary" : "ghost"} onClick={() => setEditing((e) => !e)}>
              {editing ? "Done" : "Customize"}
            </Button>
          </>
        }
      />
      <PaneBody scrollKey={scrollKey}>
        <div className="home">
          <header className="home-hero">
            <h1>{greeting()}</h1>
            <p className="muted">
              {formatLongDate()} · {counts.open ? `${counts.open} ${counts.open === 1 ? "task" : "tasks"} for today` : "Nothing due today"}
              {counts.events ? ` · ${counts.events} ${counts.events === 1 ? "event" : "events"}` : ""}
              {counts.inbox ? ` · ${counts.inbox} in inbox` : ""}
            </p>
          </header>

          <label className="home-capture">
            <Zap strokeWidth={1.75} />
            <input
              placeholder="Capture a thought, task or link…"
              value={capture}
              onChange={(e) => setCapture(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submitCapture()}
              aria-label="Quick capture"
            />
            {capture ? <Kbd keys="enter" /> : <Kbd keys="q" />}
          </label>

          <div className="widgets" data-editing={editing || undefined}>
            {layout.widgets.map((wd, i) => {
              const def = widgetDef(wd.type);
              if (!def) return null;
              return (
                <section
                  key={wd.id}
                  className="widget"
                  data-span={wd.span}
                  aria-label={def.title}
                  data-dragging={dragId === wd.id || undefined}
                  draggable={editing}
                  onDragStart={(e) => {
                    if (!editing) return;
                    e.dataTransfer.setData("application/x-base-widget", wd.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragId(wd.id);
                  }}
                  onDragEnd={() => setDragId(null)}
                  onDragOver={(e) => editing && dragId && e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOn(wd.id);
                  }}
                >
                  {editing && (
                    <div className="widget-tools">
                      <span className="widget-tools-name"><GripVertical size={14} /> Drag to reorder</span>
                      <IconButton icon={ArrowUp} size="sm" label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                      <IconButton icon={ArrowDown} size="sm" label="Move down" disabled={i === layout.widgets.length - 1} onClick={() => move(i, 1)} />
                      <IconButton
                        icon={wd.span === 2 ? Minimize2 : Maximize2}
                        size="sm"
                        label={wd.span === 2 ? "Half width" : "Full width"}
                        onClick={() => save(layout.widgets.map((x) => (x.id === wd.id ? { ...x, span: x.span === 2 ? 1 : 2 } : x)))}
                      />
                      <IconButton icon={X} size="sm" label="Remove widget" onClick={() => save(layout.widgets.filter((x) => x.id !== wd.id))} />
                    </div>
                  )}
                  {def.render()}
                </section>
              );
            })}
            {editing && missing.length > 0 && (
              <DropdownMenu
                trigger={<button className="widget widget-add" data-span={1}><Plus size={16} /> Add widget</button>}
                items={missing.map((d) => ({ label: d.title, onSelect: () => save([...layout.widgets, { id: d.type, type: d.type, span: 1 }]) }))}
              />
            )}
          </div>
        </div>
      </PaneBody>
    </>
  );
}

function useHeroCounts() {
  const tables = useData((s) => s.tables);
  const v = useData((s) => s.versions);
  return useMemo(() => {
    const t = today();
    let open = 0;
    for (const x of tables.tasks.values()) if (!x.deletedAt && isTaskOpen(x) && !x.someday && ((x.dueDate && x.dueDate <= t) || (x.startDate && x.startDate <= t))) open++;
    let inbox = 0;
    for (const c of tables.captures.values()) if (!c.deletedAt && !c.processedAt) inbox++;
    const events = occurrences(tables.events.values(), t, t).length;
    return { open, inbox, events };
  }, [tables, v.tasks, v.captures, v.events]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Head({ title, count, onMore, moreLabel = "View all" }: { title: string; count?: number; onMore?: () => void; moreLabel?: string }) {
  return (
    <div className="home-section-head">
      <h2>{title}</h2>
      {count !== undefined && <span className="faint tabular">{count}</span>}
      {onMore && (
        <button className="home-more" onClick={onMore}>
          {moreLabel} <ArrowRight size={12} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Widgets

function TodayWidget() {
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const selection = useUi((s) => (s.selection?.kind === "task" ? s.selection.id : null));
  const [keep, setKeep] = useState<Set<Id>>(() => new Set());
  const list = useMemo(() => {
    const t = today();
    return [...tasks.values()]
      .filter((x) => !x.deletedAt && (isTaskOpen(x) || keep.has(x.id)) && !x.someday && ((x.dueDate && x.dueDate <= t) || (x.startDate && x.startDate <= t)))
      .sort((a, b) => (a.priority || 9) - (b.priority || 9) || a.sortKey - b.sortKey);
  }, [tasks, tv, keep]); // eslint-disable-line react-hooks/exhaustive-deps
  const onToggle = useCallback((id: Id) => (setKeep((k) => new Set(k).add(id)), toggleTaskDone(id)), []);
  const onSelect = useCallback((id: Id) => setSelection({ kind: "task", id }), []);
  const open = list.filter(isTaskOpen).length;
  return (
    <>
      <Head title="Today" count={open} onMore={() => navigate({ kind: "tasks", view: "today" })} />
      {list.length ? (
        <div role="listbox" aria-label="Today's tasks" className="home-list">
          {list.slice(0, 8).map((t) => (
            <TaskRow key={t.id} id={t.id} selected={selection === t.id} editing={false} onSelect={onSelect} onToggle={onToggle} onEdit={() => {}} />
          ))}
          {list.length > 8 && <button className="home-overflow" onClick={() => navigate({ kind: "tasks", view: "today" })}>{list.length - 8} more</button>}
        </div>
      ) : (
        <div className="home-empty"><Sun size={14} strokeWidth={1.75} /> A clear day. Schedule tasks with <Kbd keys="t" /> from any task list.</div>
      )}
    </>
  );
}

function AgendaWidget() {
  const events = useData((s) => s.tables.events);
  const ev = useData((s) => s.versions.events);
  const t = today();
  const list = useMemo(() => occurrences(events.values(), t, t), [events, ev, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = Date.now();
  return (
    <>
      <Head title="Agenda" count={list.length} onMore={() => navigate({ kind: "calendar", view: "day" })} moreLabel="Calendar" />
      {list.length ? (
        <div className="home-list">
          {list.map((o) => (
            <button key={o.key} className="home-link agenda-row" data-past={o.end < now || undefined} onClick={() => navigate({ kind: "calendar", view: "day" })}>
              <span className="agenda-time tabular">{o.ev.allDay ? "All day" : formatTime(o.start)}</span>
              <span className="agenda-bar" style={o.ev.color ? { background: o.ev.color } : undefined} />
              <span className="truncate">{o.ev.title}</span>
              {o.start <= now && o.end > now && <span className="chip" data-tone="accent">Now</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="home-empty">No events today.</div>
      )}
    </>
  );
}

function InboxWidget() {
  const captures = useData((s) => s.tables.captures);
  const cv = useData((s) => s.versions.captures);
  const list = useMemo(() => [...captures.values()].filter((c) => !c.deletedAt && !c.processedAt).sort((a, b) => b.createdAt - a.createdAt), [captures, cv]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Head title="Inbox" count={list.length} onMore={() => navigate({ kind: "inbox" })} moreLabel="Process" />
      {list.length ? (
        <div className="home-list">
          {list.slice(0, 4).map((c) => (
            <button key={c.id} className="home-link" onClick={() => navigate({ kind: "inbox" })}>
              <Inbox strokeWidth={1.75} />
              <span className="truncate">{c.text.split("\n")[0]}</span>
              <span className="faint">{formatRelativeTime(c.createdAt)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="home-empty">Inbox zero. Press <Kbd keys="q" /> anywhere to capture.</div>
      )}
    </>
  );
}

function DailyWidget() {
  const pv = useData((s) => s.versions.pages);
  const t = today();
  const note = useMemo(() => dailyNoteFor(t), [t, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = (note?.content ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 4);
  return (
    <>
      <Head title="Today's note" onMore={() => navigate({ kind: "daily" })} moreLabel="Open" />
      {note ? (
        <button className="daily-preview" onClick={() => navigate({ kind: "daily" })}>
          {lines.length ? lines.map((l, i) => <span key={i} className="truncate">{l}</span>) : <span className="faint">Empty — click to write.</span>}
        </button>
      ) : (
        <button className="home-link" onClick={() => (getOrCreateDailyNote(t), navigate({ kind: "daily" }))}>
          <NotebookPen strokeWidth={1.75} /> <span>Start today's note</span>
        </button>
      )}
    </>
  );
}

function DeadlinesWidget() {
  const tables = useData((s) => s.tables);
  const v = useData((s) => s.versions);
  const t = today();
  const list = useMemo(() => {
    const end = addDays(t, 14);
    const out: Array<{ key: string; date: string; label: string; kind: "task" | "milestone" | "project"; id: string; color?: string }> = [];
    for (const x of tables.tasks.values()) if (!x.deletedAt && isTaskOpen(x) && x.dueDate && x.dueDate > t && x.dueDate <= end && !x.parentId) out.push({ key: x.id, date: x.dueDate, label: x.title, kind: "task", id: x.id });
    for (const m of tables.milestones.values()) {
      const p = tables.projects.get(m.projectId);
      if (!m.deletedAt && !m.completedAt && m.targetDate && m.targetDate <= end && p && !p.deletedAt) out.push({ key: m.id, date: m.targetDate, label: `${m.name} · ${p.name}`, kind: "milestone", id: p.id, color: p.color });
    }
    for (const p of tables.projects.values()) if (!p.deletedAt && p.status === "active" && p.targetDate && p.targetDate <= end) out.push({ key: p.id, date: p.targetDate, label: `${p.name} target`, kind: "project", id: p.id, color: p.color });
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);
  }, [tables, v.tasks, v.milestones, v.projects, t]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Head title="Upcoming deadlines" count={list.length} onMore={() => navigate({ kind: "tasks", view: "upcoming" })} />
      {list.length ? (
        <div className="home-list">
          {list.map((d) => (
            <button
              key={d.key}
              className="home-link"
              onClick={() => (d.kind === "task" ? (setSelection({ kind: "task", id: d.id }), useUi.setState({ inspectorOpen: true })) : navigate({ kind: "project", id: d.id }))}
            >
              {d.kind === "task" ? <span className="check" style={{ ["--size" as string]: "13px" }} /> : <Diamond size={13} strokeWidth={2} style={{ color: d.color }} />}
              <span className="truncate">{d.label}</span>
              <span className="chip tabular" data-tone={d.date < t ? "danger" : undefined}>{formatDueDate(d.date, t)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="home-empty">Nothing due in the next two weeks.</div>
      )}
    </>
  );
}

function ProjectsWidget() {
  const projects = useData((s) => s.tables.projects);
  const pv = useData((s) => s.versions.projects);
  const tv = useData((s) => s.versions.tasks);
  const list = useMemo(() => [...projects.values()].filter((p) => !p.deletedAt && p.status === "active").sort((a, b) => a.sortKey - b.sortKey), [projects, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  void tv;
  return (
    <>
      <Head title="Active projects" count={list.length} onMore={() => navigate({ kind: "projects" })} />
      {list.length ? (
        <div className="home-list">
          {list.slice(0, 6).map((p) => {
            const prog = projectProgress(p.id);
            return (
              <button key={p.id} className="home-link" onClick={() => navigate({ kind: "project", id: p.id })}>
                <ProjectRing projectId={p.id} color={p.color} />
                <span className="truncate">{p.name}</span>
                <span className="home-project-prog">
                  <ProgressBar ratio={prog.ratio} color={p.color} />
                  <span className="faint tabular">{Math.round(prog.ratio * 100)}%</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="home-empty">No active projects. <button className="home-more" style={{ marginLeft: 0 }} onClick={() => navigate({ kind: "projects" })}>Create one</button></div>
      )}
    </>
  );
}

function TimeWidget() {
  const entries = useData((s) => s.tables.timeEntries);
  const ev = useData((s) => s.versions.timeEntries);
  const running = useData(() => runningEntry());
  const now = useNow(!!running);
  const data = useMemo(() => {
    const t0 = atTime(today(), 0);
    const w0 = atTime(startOfWeek(today()), 0);
    const day = trackedMs((e) => (e.end ?? now) > t0, now);
    const week = trackedMs((e) => (e.end ?? now) > w0, now);
    const byProject = new Map<string, number>();
    for (const e of entries.values()) {
      if (e.deletedAt || (e.end ?? now) <= w0) continue;
      const k = e.projectId ?? "";
      byProject.set(k, (byProject.get(k) ?? 0) + (e.end ?? now) - Math.max(e.start, w0));
    }
    return { day, week, top: [...byProject.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) };
  }, [entries, ev, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const projects = useData((s) => s.tables.projects);
  return (
    <>
      <Head title="Time tracked" />
      <div className="time-stats">
        <div><div className="stat-value tabular">{formatDuration(data.day)}</div><div className="stat-label">Today</div></div>
        <div><div className="stat-value tabular">{formatDuration(data.week)}</div><div className="stat-label">This week</div></div>
      </div>
      {data.top.length > 0 && (
        <div className="home-list" style={{ marginTop: 8 }}>
          {data.top.map(([pid, ms]) => {
            const p = pid ? projects.get(pid) : undefined;
            return (
              <div key={pid || "none"} className="home-link" style={{ cursor: "default" }}>
                <span className="tag-dot" style={{ background: p?.color ?? "var(--fg-faint)" }} />
                <span className="truncate">{p?.name ?? "No project"}</span>
                <span className="faint tabular">{formatDuration(ms)}</span>
              </div>
            );
          })}
        </div>
      )}
      {!data.week && <div className="home-empty"><Timer size={14} /> Start a timer from any task's menu or details.</div>}
    </>
  );
}

function WeekWidget() {
  const tables = useData((s) => s.tables);
  const v = useData((s) => s.versions);
  const t = today();
  const days = useMemo(() => {
    const start = startOfWeek(t);
    const out = Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), due: 0, done: 0, events: 0 }));
    const idx = new Map(out.map((d, i) => [d.date, i]));
    for (const x of tables.tasks.values()) {
      if (x.deletedAt) continue;
      if (x.dueDate && idx.has(x.dueDate)) out[idx.get(x.dueDate)!]!.due++;
      if (x.completedAt && x.status === "done") {
        const d = new Date(x.completedAt);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (idx.has(key)) out[idx.get(key)!]!.done++;
      }
    }
    for (const o of occurrences(tables.events.values(), out[0]!.date, out[6]!.date)) if (idx.has(o.date)) out[idx.get(o.date)!]!.events++;
    return out;
  }, [tables, v.tasks, v.events, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(1, ...days.map((d) => d.done));
  return (
    <>
      <Head title="This week" onMore={() => navigate({ kind: "calendar", view: "week" })} moreLabel="Calendar" />
      <div className="week-strip">
        {days.map((d) => (
          <button key={d.date} className="week-day" data-today={d.date === t || undefined} onClick={() => navigate({ kind: "calendar", view: "day", date: d.date })}>
            <span className="faint">{parseLocalDate(d.date).toLocaleDateString(undefined, { weekday: "short" })}</span>
            <span className="week-bar"><span style={{ height: `${(d.done / max) * 100}%` }} /></span>
            <span className="tabular week-done">{d.done}</span>
            <span className="faint tabular week-meta">{d.due} due · {d.events} ev</span>
          </button>
        ))}
      </div>
      <div className="faint" style={{ fontSize: "var(--text-xs)", marginTop: 6 }}>Bars show tasks completed each day.</div>
    </>
  );
}

function PinnedWidget() {
  const pages = useData((s) => s.tables.pages);
  const pv = useData((s) => s.versions.pages);
  const list = useMemo(() => [...pages.values()].filter((p) => !p.deletedAt && p.pinned).sort((a, b) => a.sortKey - b.sortKey), [pages, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Head title="Pinned" />
      {list.length ? (
        <div className="home-list">
          {list.map((p) => (
            <button key={p.id} className="home-link" onClick={() => navigate({ kind: "page", id: p.id })}>
              <Pin strokeWidth={1.75} />
              <span className="truncate">{pageTitle(p.title)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="home-empty">Pin pages from their menu to keep them here.</div>
      )}
    </>
  );
}

function RecentWidget() {
  const pages = useData((s) => s.tables.pages);
  const pv = useData((s) => s.versions.pages);
  const list = useMemo(() => [...pages.values()].filter((p) => !p.deletedAt && !p.isTemplate && !p.private).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6), [pages, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Head title="Recently edited" onMore={() => navigate({ kind: "pages" })} />
      {list.length ? (
        <div className="home-list">
          {list.map((p) => (
            <button key={p.id} className="home-link" onClick={() => navigate({ kind: "page", id: p.id })}>
              <FileText strokeWidth={1.75} />
              <span className="truncate">{pageTitle(p.title)}</span>
              <span className="faint">{formatRelativeTime(p.updatedAt)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="home-empty">No pages yet.</div>
      )}
    </>
  );
}

function FocusWidget() {
  const entries = useData((s) => s.tables.timeEntries);
  const ev = useData((s) => s.versions.timeEntries);
  const running = useData(() => runningEntry());
  const stats = useMemo(() => {
    const t0 = atTime(today(), 0);
    let sessions = 0;
    let ms = 0;
    for (const e of entries.values()) {
      if (e.deletedAt || !e.plannedMin || !e.end || e.end < t0) continue;
      sessions++;
      ms += e.end - e.start;
    }
    return { sessions, ms };
  }, [entries, ev]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Head title="Focus" />
      <div className="time-stats">
        <div><div className="stat-value tabular">{stats.sessions}</div><div className="stat-label">Sessions today</div></div>
        <div><div className="stat-value tabular">{formatDuration(stats.ms)}</div><div className="stat-label">Focused today</div></div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        {[25, 50, 90].map((m) => (
          <Button key={m} size="sm" variant="secondary" disabled={!!running?.plannedMin} onClick={() => startFocus(m, useUi.getState().selection?.kind === "task" ? useUi.getState().selection!.id : null)}>
            <Target strokeWidth={1.75} /> {m} min
          </Button>
        ))}
      </div>
    </>
  );
}

function HabitsWidget() {
  const habits = useData((s) => s.tables.habits);
  const hv = useData((s) => s.versions.habits);
  useData((s) => s.versions.habitLogs);
  const stats = habitStatsIndex();
  const t = today();
  const list = useMemo(
    () => [...habits.values()].filter((h) => !h.deletedAt && !h.archivedAt && !h.pausedAt && (stats.get(h.id)?.dueToday || stats.get(h.id)?.doneToday)).sort((a, b) => a.sortKey - b.sortKey),
    [habits, hv, stats], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const done = list.filter((h) => stats.get(h.id)?.doneToday).length;
  return (
    <>
      <Head title="Habits" count={list.length ? list.length - done : undefined} onMore={() => navigate({ kind: "habits" })} moreLabel="All habits" />
      {list.length ? (
        <div className="home-list">
          {list.slice(0, 8).map((h) => {
            const s = stats.get(h.id)!;
            return (
              <div key={h.id} className="home-link home-habit" data-done={s.doneToday || undefined}>
                <HabitCheck habit={h} value={s.valueToday} date={t} size={18} />
                <button className="truncate grow home-habit-name" onClick={() => navigate({ kind: "habit", id: h.id })}>{h.name}</button>
                <span className="faint tabular">{h.kind === "boolean" ? streakLabel(s.streak, s.unit) : `${s.valueToday}/${describeTarget(h)}`}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="home-empty">No habits due today. <button className="home-more" onClick={() => navigate({ kind: "habits" })}>Set one up <ArrowRight size={12} /></button></div>
      )}
    </>
  );
}

function GoalsWidget() {
  const goals = useData((s) => s.tables.goals);
  useData((s) => s.versions.goals);
  useData((s) => s.versions.projects);
  useData((s) => s.versions.tasks);
  const idx = goalIndex();
  const list = [...goals.values()]
    .filter((g) => !g.deletedAt && !g.archivedAt && g.status === "active" && g.level !== "vision")
    .sort((a, b) => levelRank(b.level) - levelRank(a.level) || (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999"))
    .slice(0, 6);
  const t = today();
  return (
    <>
      <Head title="Goal progress" onMore={() => navigate({ kind: "goals" })} moreLabel="Goals" />
      {list.length ? (
        <div className="home-list">
          {list.map((g) => {
            const r = idx.progress.get(g.id) ?? null;
            return (
              <button key={g.id} className="home-link" onClick={() => navigate({ kind: "goal", id: g.id })}>
                <Ring ratio={r} color={g.color} size={15} />
                <span className="truncate grow">{g.name}</span>
                {g.targetDate && <span className="faint">{formatDueDate(g.targetDate, t)}</span>}
                <span className="tabular faint">{pctLabel(r)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="home-empty"><Target size={14} strokeWidth={1.75} /> No active goals. <button className="home-more" onClick={() => navigate({ kind: "goals" })}>Add one <ArrowRight size={12} /></button></div>
      )}
    </>
  );
}

function JournalWidget() {
  const prompts = useUi((s) => s.journalPrompts);
  const pv = useData((s) => s.versions.pages);
  const t = today();
  const note = useMemo(() => dailyNoteFor(t), [t, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const prompt = promptFor(t, prompts.length ? prompts : DEFAULT_PROMPTS);
  const set = (patch: { mood?: number | null; energy?: number | null }, label: string) => patchRecord("pages", (note ?? dailyNote(t)).id, patch, label);
  return (
    <>
      <Head title="Journal" onMore={() => navigate({ kind: "journal" })} moreLabel="Open" />
      <p className="home-prompt">{prompt}</p>
      <div className="home-journal-row">
        <Button size="sm" variant="secondary" onClick={() => newEntry("entry", prompt)}><NotebookPen strokeWidth={1.75} /> Write</Button>
        <Scale label="Mood" value={note?.mood} labels={MOOD_LABELS} onChange={(mood) => set({ mood }, "Set mood")} />
      </div>
      <div className="home-journal-row">
        <span />
        <Scale label="Energy" value={note?.energy} labels={ENERGY_LABELS} onChange={(energy) => set({ energy }, "Set energy")} />
      </div>
    </>
  );
}

function ReviewWidget() {
  const v = useData((s) => s.versions);
  const t = today();
  const { from, to } = periodOf("weekly", t);
  const s = useMemo(() => reviewSummary(from, to), [from, to, v.tasks, v.habits, v.habitLogs, v.timeEntries, v.goals, v.projects, v.milestones]); // eslint-disable-line react-hooks/exhaustive-deps
  const met = s.habits.reduce((a, h) => a + h.met, 0);
  const expected = s.habits.reduce((a, h) => a + h.expected, 0);
  const checkIns = s.goals.reduce((a, g) => a + g.checkIns.length, 0);
  return (
    <>
      <Head title="Week in review" onMore={() => openReview("weekly")} moreLabel="Write weekly review" />
      <div className="time-stats review-widget-stats">
        <div><div className="stat-value tabular">{s.completedTasks.length}</div><div className="stat-label">Tasks done</div></div>
        <div><div className="stat-value tabular">{expected ? `${Math.round((met / expected) * 100)}%` : "—"}</div><div className="stat-label">Habits kept</div></div>
        <div><div className="stat-value tabular">{formatDuration(s.totalMs)}</div><div className="stat-label">Tracked</div></div>
        <div><div className="stat-value tabular">{checkIns}</div><div className="stat-label">Goal check-ins</div></div>
      </div>
      {s.projects.filter((p) => p.completed).length > 0 && (
        <div className="home-list" style={{ marginTop: 10 }}>
          {s.projects.filter((p) => p.completed).slice(0, 4).map((p) => (
            <button key={p.project.id} className="home-link" onClick={() => navigate({ kind: "project", id: p.project.id })}>
              <span className="tag-dot" style={{ background: p.project.color }} />
              <span className="truncate grow">{p.project.name}</span>
              <span className="faint tabular">+{p.completed} done</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// ---- Phase 6 widgets ---------------------------------------------------------------

function FollowUpsWidget() {
  const people = useData((s) => s.tables.people);
  useData((s) => s.versions.people);
  const t = today();
  const soon = addDays(t, 7);
  const list = [...people.values()]
    .filter((p) => !p.deletedAt && !p.archivedAt && p.followUpDate && p.followUpDate <= soon)
    .sort((a, b) => (a.followUpDate! < b.followUpDate! ? -1 : 1))
    .slice(0, 6);
  return (
    <>
      <Head title="Follow-ups" count={list.length} onMore={() => navigate({ kind: "people", view: "followups" })} moreLabel="People" />
      {list.length ? (
        <div className="home-list">
          {list.map((p) => (
            <button key={p.id} className="home-link" onClick={() => navigate({ kind: "person", id: p.id })}>
              <Avatar person={p} />
              <span className="truncate grow">{p.name}{p.followUpNote && <span className="faint"> · {p.followUpNote}</span>}</span>
              <span className="faint tabular" data-tone={p.followUpDate! < t ? "danger" : undefined}>{formatDueDate(p.followUpDate!, t)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="home-empty">No one to follow up with this week.</div>
      )}
    </>
  );
}

function LearningWidget() {
  const skills = useData((s) => s.tables.skills);
  const items = useData((s) => s.tables.learningItems);
  useData((s) => s.versions.skills);
  useData((s) => s.versions.learningItems);
  useData((s) => s.versions.timeEntries);
  const idx = learningIndex();
  const top = prioritiseSkills([...skills.values()].filter((s) => !s.deletedAt && !s.archivedAt)).slice(0, 3);
  const active = [...items.values()].filter((i) => !i.deletedAt && i.status === "active").slice(0, 3);
  return (
    <>
      <Head title="Learning" onMore={() => navigate({ kind: "learning" })} moreLabel="Dashboard" />
      {top.length || active.length ? (
        <div className="home-list">
          {top.map((s) => (
            <button key={s.id} className="home-link" onClick={() => navigate({ kind: "skill", id: s.id })}>
              <span className="tag-dot" style={{ background: s.color }} />
              <span className="truncate grow">{s.name}</span>
              <LevelDots level={s.level} target={s.targetLevel} color={s.color} label={s.name} />
              <span className="faint tabular">{Math.round((idx.minutesOf.get(s.id) ?? 0) / 60)} h</span>
            </button>
          ))}
          {active.map((i) => {
            const r = itemRatio(i);
            return (
              <button key={i.id} className="home-link" onClick={() => navigate({ kind: "learning", view: "library" })}>
                <span className="truncate grow">{i.title}</span>
                {r !== null && <ProgressBar ratio={r} />}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="home-empty">No skills yet. <button className="home-more" onClick={() => navigate({ kind: "learning", view: "skills" })}>Add one <ArrowRight size={12} /></button></div>
      )}
    </>
  );
}

function MoneyWidget() {
  useData((s) => s.versions.transactions);
  useData((s) => s.workspaces);
  const fx = financeSettings();
  const t = today();
  const month = monthOf(t);
  const idx = financeIndex();
  const flow = cashFlow(idx.all, [month], fx).flows[0]!;
  const top = spendingByCategory(idx.all, `${month}-01`, t, fx).rows.slice(0, 4);
  return (
    <>
      <Head title="Money this month" onMore={() => navigate({ kind: "finance" })} moreLabel="Finance" />
      {idx.all.length ? (
        <div className="home-list">
          <div className="home-link"><span className="grow">In</span><span className="tabular">{formatMoney(flow.income, fx.baseCurrency)}</span></div>
          <div className="home-link"><span className="grow">Out</span><span className="tabular">{formatMoney(flow.expense, fx.baseCurrency)}</span></div>
          {top.map((c) => (
            <div key={c.category} className="home-link"><span className="grow faint truncate">{c.category}</span><span className="tabular faint">{formatMoney(c.amount, fx.baseCurrency)}</span></div>
          ))}
        </div>
      ) : (
        <div className="home-empty">No transactions yet. <button className="home-more" onClick={() => navigate({ kind: "finance", view: "transactions" })}>Add one <ArrowRight size={12} /></button></div>
      )}
    </>
  );
}
