import { useCallback, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Moon, Plus, Power, Target } from "lucide-react";
import { Button, Dialog, IconButton, Segmented, TaskCheck } from "@/design/ui";
import {
  dailyNoteFor, ensurePageDoc, getOrCreateDailyNote, getRecord, patchMany, patchRecord, savePageDoc, startFocus, toggleTaskDone, useData,
} from "@/data/store";
import { addDays, formatDueDate, formatLongDate, parseLocalDate, today, toLocalDate } from "@/domain/dates";
import { atTime, formatDuration, startOfWeek, weekDates } from "@/domain/calendar";
import { availableMinutes, plannedFor, workload } from "@/domain/planning";
import { isTaskOpen, type DocNode, type Id, type Task } from "@/domain/types";
import { navigate, setSelection, useUi } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import type { PlannerView } from "@/app/routes";
import { TaskRow } from "@/modules/tasks/TaskRow";
import { TimeGrid } from "@/modules/calendar/CalendarView";
import { EventDialog } from "@/modules/calendar/EventDialog";
import { occurrences } from "@/modules/calendar/events";

const TASK_MIME = "application/x-base-task";

/** Busy (non-task) timed events per date, for availability. */
function useBusy(from: string, to: string) {
  const events = useData((s) => s.tables.events);
  const calendars = useData((s) => s.tables.calendars);
  const ev = useData((s) => s.versions.events);
  return useMemo(() => {
    const hidden = new Set([...calendars.values()].filter((c) => !c.visible).map((c) => c.id));
    const map = new Map<string, Array<{ start: number; end: number }>>();
    for (const o of occurrences(events.values(), from, to, hidden)) {
      if (o.ev.allDay || o.ev.taskId) continue;
      (map.get(o.date) ?? map.set(o.date, []).get(o.date)!).push({ start: o.start, end: o.end });
    }
    return map;
  }, [events, calendars, ev, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
}

function CapacityBar({ planned, available, compact }: { planned: number; available: number; compact?: boolean }) {
  const over = planned > available;
  const ratio = available ? Math.min(1, planned / available) : planned ? 1 : 0;
  return (
    <div className="capacity" data-over={over || undefined} data-compact={compact || undefined}>
      <div className="capacity-track"><span style={{ transform: `scaleX(${ratio})` }} /></div>
      <div className="capacity-label tabular">
        {formatDuration(planned * 60_000)} planned · {available ? `${formatDuration(available * 60_000)} free` : "day off"}
        {over && available > 0 && <span> · {formatDuration((planned - available) * 60_000)} over</span>}
      </div>
    </div>
  );
}

export default function Planner({ view, date, scrollKey }: { view: PlannerView; date?: string; scrollKey: string }) {
  const day = date ?? today();
  const go = (p: { view?: PlannerView; date?: string }) => navigate({ kind: "planner", view: p.view ?? view, date: p.date ?? day });
  const step = (dir: 1 | -1) => go({ date: view === "year" ? addDays(day, dir * 365) : addDays(day, dir * (view === "week" ? 7 : 1)) });
  const d = parseLocalDate(day);
  const title = view === "year" ? String(d.getFullYear()) : view === "week" ? `Week of ${formatDueDate(startOfWeek(day), today())}` : formatLongDate(d);
  return (
    <>
      <PaneHeader />
      <div className="cal-toolbar">
        <Button size="sm" onClick={() => go({ date: today() })}>Today</Button>
        <IconButton icon={ChevronLeft} size="sm" label="Previous" onClick={() => step(-1)} />
        <IconButton icon={ChevronRight} size="sm" label="Next" onClick={() => step(1)} />
        <h2 className="cal-title">{title}</h2>
        <Segmented<PlannerView> label="Planner view" value={view} onChange={(v) => go({ view: v })} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "year", label: "Year" }]} />
      </div>
      {view === "day" && <DayPlan day={day} />}
      {view === "week" && <WeekPlan day={day} scrollKey={scrollKey} />}
      {view === "year" && <YearView day={day} scrollKey={scrollKey} />}
      <EventDialog />
    </>
  );
}

// ---------------------------------------------------------------------------
// Day

function DayPlan({ day }: { day: string }) {
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const hours = useUi((s) => s.workHours);
  const selection = useUi((s) => (s.selection?.kind === "task" ? s.selection.id : null));
  const busy = useBusy(day, day);
  const isToday = day === today();
  const [keep, setKeep] = useState<Set<Id>>(() => new Set());
  const [shutdown, setShutdown] = useState(false);
  const planned = useMemo(() => plannedFor(tasks.values(), day, isToday), [tasks, tv, day, isToday]); // eslint-disable-line react-hooks/exhaustive-deps
  const doneToday = useMemo(() => {
    const t0 = atTime(day, 0);
    const t1 = atTime(addDays(day, 1), 0);
    return [...tasks.values()].filter((t) => !t.deletedAt && t.status === "done" && t.completedAt && t.completedAt >= t0 && t.completedAt < t1);
  }, [tasks, tv, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const candidates = useMemo(
    () =>
      [...tasks.values()]
        .filter((t) => !t.deletedAt && isTaskOpen(t) && !t.someday && !t.parentId && (!t.dueDate || t.dueDate > day) && !(t.startDate && t.startDate <= day))
        .sort((a, b) => (a.priority || 9) - (b.priority || 9) || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"))
        .slice(0, 8),
    [tasks, tv, day], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const load = workload(planned);
  const avail = availableMinutes(day, hours, busy.get(day) ?? []);
  const onToggle = useCallback((id: Id) => (setKeep((k) => new Set(k).add(id)), toggleTaskDone(id)), []);
  const onSelect = useCallback((id: Id) => setSelection({ kind: "task", id }), []);
  const shown = [...planned, ...doneToday.filter((t) => keep.has(t.id))];

  return (
    <div className="planner-day">
      <section className="planner-list">
        <CapacityBar planned={load.minutes} available={avail} />
        {load.unestimated > 0 && <p className="faint planner-note">{load.unestimated} task{load.unestimated === 1 ? "" : "s"} without an estimate count as 30 min. Set estimates in each task's details.</p>}
        <div className="home-section-head" style={{ marginTop: 16 }}>
          <h2>{isToday ? "Today's plan" : `Plan for ${formatDueDate(day, today())}`}</h2>
          <span className="faint tabular">{planned.length}</span>
          <span className="faint planner-hint">Drag onto the timeline to time-block</span>
        </div>
        <div className="home-list" role="listbox" aria-label="Planned tasks">
          {shown.map((t) => (
            <div key={t.id} className="planner-task" draggable onDragStart={(e) => e.dataTransfer.setData(TASK_MIME, t.id)}>
              <TaskRow id={t.id} selected={selection === t.id} editing={false} onSelect={onSelect} onToggle={onToggle} onEdit={() => {}} />
              <EstimateInput task={t} />
            </div>
          ))}
          {!shown.length && <div className="home-empty">Nothing planned yet. Add tasks from the suggestions below.</div>}
        </div>
        {candidates.length > 0 && (
          <>
            <div className="home-section-head" style={{ marginTop: 20 }}><h2>Suggestions</h2><span className="faint">by priority and due date</span></div>
            <div className="home-list">
              {candidates.map((t) => (
                <div key={t.id} className="planner-suggest">
                  <span className="truncate grow">{t.title}</span>
                  {t.dueDate && <span className="chip tabular">{formatDueDate(t.dueDate, today())}</span>}
                  <Button size="sm" variant="ghost" onClick={() => patchRecord("tasks", t.id, { dueDate: day, someday: false }, "Plan task")}>
                    <Plus strokeWidth={1.75} /> Plan
                  </Button>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="planner-actions">
          <Button size="sm" variant="secondary" onClick={() => startFocus(25, selection)}><Target strokeWidth={1.75} /> Focus 25 min{selection ? " on selected" : ""}</Button>
          {isToday && <Button size="sm" variant="secondary" onClick={() => setShutdown(true)}><Power strokeWidth={1.75} /> Shut down day</Button>}
        </div>
      </section>
      <section className="planner-grid">
        <TimeGrid dates={[day]} />
      </section>
      <ShutdownDialog open={shutdown} onClose={() => setShutdown(false)} day={day} done={doneToday} unfinished={planned} />
    </div>
  );
}

function EstimateInput({ task }: { task: Task }) {
  return (
    <input
      className="estimate-input tabular"
      type="number"
      min={0}
      step={15}
      placeholder="30"
      value={task.estimateMin ?? ""}
      aria-label={`Estimate for ${task.title} in minutes`}
      title="Estimate (minutes)"
      onChange={(e) => patchRecord("tasks", task.id, { estimateMin: e.target.value ? Math.max(0, Number(e.target.value)) : null }, "Set estimate")}
    />
  );
}

/**
 * End-of-day routine: review what got done, decide what happens to the rest,
 * write a short reflection into today's note.
 */
function ShutdownDialog({ open, onClose, day, done, unfinished }: { open: boolean; onClose: () => void; day: string; done: Task[]; unfinished: Task[] }) {
  const [reflection, setReflection] = useState("");
  const [moves, setMoves] = useState<Record<Id, "tomorrow" | "someday" | "keep">>({});
  const choice = (id: Id) => moves[id] ?? "tomorrow";
  const finish = () => {
    const tomorrow = addDays(day, 1);
    const toTomorrow = unfinished.filter((t) => choice(t.id) === "tomorrow").map((t) => t.id);
    const toSomeday = unfinished.filter((t) => choice(t.id) === "someday").map((t) => t.id);
    if (toTomorrow.length) patchMany("tasks", toTomorrow, { dueDate: tomorrow, startDate: null }, "Move to tomorrow");
    if (toSomeday.length) patchMany("tasks", toSomeday, { dueDate: null, startDate: null, someday: true }, "Move to someday");
    // Append a shutdown section to today's note.
    const note = dailyNoteFor(day) ?? getOrCreateDailyNote(day);
    const doc = ensurePageDoc(note.id);
    const p = (text: string): DocNode => (text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" });
    const blocks: DocNode[] = [
      { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Shutdown" }] },
      p(`Completed ${done.length} task${done.length === 1 ? "" : "s"}${toTomorrow.length ? ` · moved ${toTomorrow.length} to tomorrow` : ""}.`),
    ];
    if (done.length) blocks.push({ type: "bulletList", content: done.slice(0, 20).map((t) => ({ type: "listItem", content: [p(t.title)] })) });
    if (reflection.trim()) blocks.push(p(reflection.trim()));
    savePageDoc(note.id, { ...doc, content: [...(doc.content ?? []), ...blocks] });
    toast({ title: "Day shut down", description: "Summary added to today's note.", tone: "success", action: { label: "Open note", run: () => navigate({ kind: "daily" }) } });
    setReflection("");
    setMoves({});
    onClose();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Shut down the day"
      className="shutdown-dialog"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={finish}>Finish day</Button></>}
    >
      <div className="dialog-body shutdown">
        <div className="inspector-label">Done today · {done.length}</div>
        <ul className="shutdown-done">
          {done.slice(0, 12).map((t) => <li key={t.id} className="truncate">✓ {t.title}</li>)}
          {!done.length && <li className="faint">Nothing marked done today.</li>}
        </ul>
        {unfinished.length > 0 && (
          <>
            <div className="inspector-label" style={{ marginTop: 12 }}>Still open · {unfinished.length}</div>
            {unfinished.map((t) => (
              <div key={t.id} className="shutdown-row">
                <span className="truncate grow">{t.title}</span>
                <Segmented<"tomorrow" | "someday" | "keep">
                  label={`What to do with ${t.title}`}
                  value={choice(t.id)}
                  onChange={(v) => setMoves((m) => ({ ...m, [t.id]: v }))}
                  options={[{ value: "tomorrow", label: "Tomorrow" }, { value: "someday", label: "Someday" }, { value: "keep", label: "Keep" }]}
                />
              </div>
            ))}
          </>
        )}
        <div className="inspector-label" style={{ marginTop: 12 }}>Reflection</div>
        <textarea className="input event-notes" rows={3} placeholder="What went well? What will you do first tomorrow?" value={reflection} onChange={(e) => setReflection(e.target.value)} aria-label="Reflection" />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Week

function WeekPlan({ day, scrollKey }: { day: string; scrollKey: string }) {
  const tasks = useData((s) => s.tables.tasks);
  const tv = useData((s) => s.versions.tasks);
  const hours = useUi((s) => s.workHours);
  const dates = weekDates(day);
  const busy = useBusy(dates[0]!, dates[6]!);
  const t0 = today();
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const d of dates) map.set(d, plannedFor(tasks.values(), d, d === t0));
    return map;
  }, [tasks, tv, day, t0]); // eslint-disable-line react-hooks/exhaustive-deps
  const backlog = useMemo(
    () => [...tasks.values()].filter((t) => !t.deletedAt && isTaskOpen(t) && !t.someday && !t.parentId && !t.dueDate && !t.startDate)
      .sort((a, b) => (a.priority || 9) - (b.priority || 9) || a.sortKey - b.sortKey).slice(0, 60),
    [tasks, tv], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const drop = (date: string | null) => (e: React.DragEvent) => {
    const id = e.dataTransfer.getData(TASK_MIME);
    if (!id || !getRecord("tasks", id)) return;
    e.preventDefault();
    patchRecord("tasks", id, { dueDate: date, startDate: null, someday: false }, date ? "Plan task" : "Unschedule task");
  };
  const allow = (e: React.DragEvent) => e.dataTransfer.types.includes(TASK_MIME) && e.preventDefault();
  const card = (t: Task) => (
    <div key={t.id} className="week-card" draggable onDragStart={(e) => e.dataTransfer.setData(TASK_MIME, t.id)} onClick={() => (setSelection({ kind: "task", id: t.id }), useUi.setState({ inspectorOpen: true }))}>
      <TaskCheck checked={t.status === "done"} priority={t.priority} onToggle={() => toggleTaskDone(t.id)} label="Complete task" />
      <span className="truncate grow">{t.title}</span>
      {t.estimateMin ? <span className="faint tabular">{t.estimateMin}m</span> : null}
    </div>
  );
  const weekLoad = dates.reduce((n, d) => n + workload(byDay.get(d)!).minutes, 0);
  const weekAvail = dates.reduce((n, d) => n + availableMinutes(d, hours, busy.get(d) ?? []), 0);
  return (
    <PaneBody scrollKey={scrollKey} className="planner-week-body">
      <div className="planner-week-summary"><CapacityBar planned={weekLoad} available={weekAvail} /></div>
      <div className="planner-week">
        <section className="week-col week-backlog" onDragOver={allow} onDrop={drop(null)}>
          <div className="week-col-head"><span>Unscheduled</span><span className="faint tabular">{backlog.length}</span></div>
          <div className="week-col-list">{backlog.map(card)}</div>
        </section>
        {dates.map((d) => {
          const list = byDay.get(d)!;
          const load = workload(list).minutes;
          const avail = availableMinutes(d, hours, busy.get(d) ?? []);
          const dd = parseLocalDate(d);
          return (
            <section key={d} className="week-col" data-today={d === t0 || undefined} data-past={d < t0 || undefined} onDragOver={allow} onDrop={drop(d)}>
              <button className="week-col-head" onClick={() => navigate({ kind: "planner", view: "day", date: d })}>
                <span>{dd.toLocaleDateString(undefined, { weekday: "short" })} <b>{dd.getDate()}</b></span>
                <span className="faint tabular">{list.length}</span>
              </button>
              <CapacityBar planned={load} available={avail} compact />
              <div className="week-col-list">{list.map(card)}</div>
            </section>
          );
        })}
      </div>
    </PaneBody>
  );
}

// ---------------------------------------------------------------------------
// Year

function YearView({ day, scrollKey }: { day: string; scrollKey: string }) {
  const tasks = useData((s) => s.tables.tasks);
  const events = useData((s) => s.tables.events);
  const milestones = useData((s) => s.tables.milestones);
  const tv = useData((s) => s.versions.tasks);
  const ev = useData((s) => s.versions.events);
  const year = parseLocalDate(day).getFullYear();
  const t0 = today();
  const { counts, marks, max } = useMemo(() => {
    const counts = new Map<string, number>();
    const marks = new Set<string>();
    const add = (d: string) => counts.set(d, (counts.get(d) ?? 0) + 1);
    for (const t of tasks.values()) {
      if (t.deletedAt) continue;
      if (t.status === "done" && t.completedAt) add(toLocalDate(new Date(t.completedAt)));
      if (isTaskOpen(t) && t.dueDate?.startsWith(String(year))) add(t.dueDate);
    }
    for (const o of occurrences(events.values(), `${year}-01-01`, `${year}-12-31`)) add(o.date);
    for (const m of milestones.values()) if (!m.deletedAt && m.targetDate) marks.add(m.targetDate);
    return { counts, marks, max: Math.max(1, ...counts.values()) };
  }, [tasks, events, milestones, tv, ev, year]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PaneBody scrollKey={scrollKey}>
      <div className="year-grid">
        {Array.from({ length: 12 }, (_, m) => {
          const first = new Date(year, m, 1);
          const lead = (first.getDay() + 6) % 7;
          const len = new Date(year, m + 1, 0).getDate();
          return (
            <section key={m} className="year-month">
              <button className="year-month-name" onClick={() => navigate({ kind: "calendar", view: "month", date: toLocalDate(first) })}>
                {first.toLocaleDateString(undefined, { month: "long" })}
              </button>
              <div className="year-days">
                {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
                {Array.from({ length: len }, (_, i) => {
                  const d = toLocalDate(new Date(year, m, i + 1));
                  const n = counts.get(d) ?? 0;
                  return (
                    <button
                      key={d}
                      className="year-day tabular"
                      data-today={d === t0 || undefined}
                      data-mark={marks.has(d) || undefined}
                      style={{ ["--heat" as string]: n ? 0.15 + (n / max) * 0.7 : 0 }}
                      title={`${formatDueDate(d, t0)} · ${n} item${n === 1 ? "" : "s"}${marks.has(d) ? " · milestone" : ""}`}
                      onClick={() => navigate({ kind: "planner", view: "day", date: d })}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <p className="faint year-legend"><Moon size={12} /> Shading = tasks completed or due and events per day · ring = milestone</p>
    </PaneBody>
  );
}
