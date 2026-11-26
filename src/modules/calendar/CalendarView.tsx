import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, PanelRight, Plus, Repeat } from "lucide-react";
import { Button, IconButton, Kbd, Segmented, TaskCheck } from "@/design/ui";
import { createEvent, editOccurrence, getRecord, patchRecord, toggleTaskDone, useData } from "@/data/store";
import { CalendarsPanel } from "./CalendarsPanel";
import { addMonths, atTime, formatTime, layoutDay, localDateOf, minutesOfDay, monthGrid, weekDates } from "@/domain/calendar";
import { addDays, formatDueDate, parseLocalDate, today } from "@/domain/dates";
import { isTaskOpen, type Task } from "@/domain/types";
import { navigate, setSelection, useUi } from "@/state/ui";
import { isEditableTarget, isOverlayOpen } from "@/app/shortcuts";
import { PaneHeader, usePane } from "@/app/shell/Pane";
import type { CalendarView as View } from "@/app/routes";
import { occurrences, type Occurrence } from "./events";
import { EventDialog, askScope, openEditEvent, openNewEvent } from "./EventDialog";

const HOUR = 48; // px per hour
const SNAP = 15; // minutes
const TASK_MIME = "application/x-base-task";

const snap = (m: number) => Math.max(0, Math.min(24 * 60, Math.round(m / SNAP) * SNAP));
const MONTH = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const DOW = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/** Colour for an occurrence: its own, else its calendar's. */
export function occColor(o: Occurrence): string | null {
  if (o.ev.color) return o.ev.color;
  return o.ev.calendarId ? (useData.getState().tables.calendars.get(o.ev.calendarId)?.color ?? null) : null;
}
const evStyle = (o: Occurrence) => {
  const c = occColor(o);
  return c ? { ["--ev" as string]: c } : undefined;
};
const occRef = (o: Occurrence) => ({ date: o.date, start: o.start });

function useRangeData(from: string, to: string) {
  const events = useData((s) => s.tables.events);
  const tasks = useData((s) => s.tables.tasks);
  const calendars = useData((s) => s.tables.calendars);
  const ev = useData((s) => s.versions.events);
  const tv = useData((s) => s.versions.tasks);
  const cv = useData((s) => s.versions.calendars);
  return useMemo(() => {
    const hidden = new Set([...calendars.values()].filter((c) => !c.visible || c.deletedAt).map((c) => c.id));
    const occ = occurrences(events.values(), from, to, hidden);
    const due = new Map<string, Task[]>();
    for (const t of tasks.values()) {
      if (t.deletedAt || !t.dueDate || t.dueDate < from || t.dueDate > to) continue;
      (due.get(t.dueDate) ?? due.set(t.dueDate, []).get(t.dueDate)!).push(t);
    }
    return { occ, due };
  }, [events, tasks, calendars, ev, tv, cv, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function CalendarView({ view, date }: { view: View; date?: string }) {
  const day = date ?? today();
  const { focused } = usePane();
  const [panel, setPanel] = useState(true);
  const go = (patch: { view?: View; date?: string }) => navigate({ kind: "calendar", view: patch.view ?? view, date: patch.date ?? day });
  const step = (dir: 1 | -1) => go({ date: view === "month" ? addMonths(day, dir) : addDays(day, dir * (view === "week" ? 7 : 1)) });

  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target) || isOverlayOpen()) return;
      const k = e.key;
      if (k === "t") go({ date: today() });
      else if (k === "j" || k === "ArrowRight") step(1);
      else if (k === "k" || k === "ArrowLeft") step(-1);
      else if (k === "d" || k === "w" || k === "m") go({ view: k === "d" ? "day" : k === "w" ? "week" : "month" });
      else return;
      e.preventDefault();
    };
    const onNew = (e: Event) => {
      e.preventDefault();
      openNewEvent(day);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("base:new", onNew);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("base:new", onNew);
    };
  });

  const d = parseLocalDate(day);
  const title =
    view === "month" ? MONTH.format(d) : view === "day" ? d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : (() => {
      const w = weekDates(day);
      const a = parseLocalDate(w[0]!);
      const b = parseLocalDate(w[6]!);
      return a.getMonth() === b.getMonth() ? MONTH.format(a) : `${a.toLocaleDateString(undefined, { month: "short" })} – ${b.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`;
    })();

  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => openNewEvent(day)}><Plus strokeWidth={1.75} /> Event <Kbd keys="c" /></Button>
            <IconButton icon={PanelRight} label="Tasks to schedule" aria-pressed={panel} onClick={() => setPanel((p) => !p)} />
          </>
        }
      />
      <div className="cal-toolbar">
        <Button size="sm" onClick={() => go({ date: today() })}>Today</Button>
        <IconButton icon={ChevronLeft} size="sm" label="Previous" onClick={() => step(-1)} />
        <IconButton icon={ChevronRight} size="sm" label="Next" onClick={() => step(1)} />
        <h2 className="cal-title">{title}</h2>
        <Segmented<View> label="Calendar view" value={view} onChange={(v) => go({ view: v })} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
      </div>
      <div className="cal-body">
        <div className="cal-main">
          {view === "month" ? <MonthView day={day} onOpenDay={(dd) => go({ view: "day", date: dd })} /> : <TimeGrid dates={view === "week" ? weekDates(day) : [day]} />}
        </div>
        {panel && <SidePanel />}
      </div>
      <EventDialog />
    </>
  );
}

// ---------------------------------------------------------------------------
// Week / day grid

type Drag =
  | { kind: "create"; date: string; from: number; to: number }
  | { kind: "move"; occ: Occurrence; date: string; startMin: number; grab: number; moved: boolean }
  | { kind: "resize"; occ: Occurrence; endMin: number };

export function TimeGrid({ dates }: { dates: string[] }) {
  const { occ, due } = useRangeData(dates[0]!, dates[dates.length - 1]!);
  const scroller = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const t0 = today();

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  useLayoutEffect(() => {
    // Start scrolled to ~7:30 so the working day is visible.
    if (scroller.current) scroller.current.scrollTop = HOUR * 7.5;
  }, []);

  const pointToSlot = (clientX: number, clientY: number) => {
    const box = colsRef.current!.getBoundingClientRect();
    const col = Math.max(0, Math.min(dates.length - 1, Math.floor(((clientX - box.left) / box.width) * dates.length)));
    const min = ((clientY - box.top) / HOUR) * 60;
    return { date: dates[col]!, min };
  };

  // The ref mirrors the drag state so pointer handlers read it without side effects in state updaters.
  const dragRef = useRef<Drag | null>(null);
  const update = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const { date, min } = pointToSlot(e.clientX, e.clientY);
      if (d.kind === "create") update({ ...d, to: snap(min) });
      else if (d.kind === "move") update({ ...d, date, startMin: snap(min - d.grab), moved: d.moved || Math.abs(snap(min - d.grab) - d.startMin) > 0 || date !== d.date });
      else update({ ...d, endMin: Math.max(snap(min), minutesOfDay(d.occ.start) + SNAP) });
    };
    const onUp = () => {
      const d = dragRef.current;
      update(null);
      if (!d) return;
      if (d.kind === "create") {
        const a = Math.min(d.from, d.to);
        const b = Math.max(d.from, d.to);
        openNewEvent(d.date, a, b - a < SNAP ? a + 60 : b);
      } else if (d.kind === "move") {
        if (!d.moved) openEditEvent(d.occ.ev, occRef(d.occ));
        else {
          const delta = atTime(d.date, d.startMin) - d.occ.start;
          if (delta) changeTimes(d.occ, d.occ.start + delta, d.occ.end + delta, "Move event");
        }
      } else {
        changeTimes(d.occ, d.occ.start, atTime(d.occ.date, d.endMin), "Resize event");
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const timed = occ.filter((o) => !o.ev.allDay);
  const allDay = occ.filter((o) => o.ev.allDay);
  const hasAllDayRow = allDay.length > 0 || dates.some((d) => due.get(d)?.length);

  return (
    <div className="cal-grid-wrap" style={{ ["--cols" as string]: dates.length }}>
      <div className="cal-head">
        <div className="cal-gutter" />
        {dates.map((d) => {
          const dd = parseLocalDate(d);
          return (
            <button key={d} className="cal-day-head" data-today={d === t0} onClick={() => navigate({ kind: "calendar", view: "day", date: d })}>
              <span className="cal-dow">{DOW.format(dd)}</span>
              <span className="cal-dom">{dd.getDate()}</span>
            </button>
          );
        })}
      </div>
      {hasAllDayRow && (
        <div className="cal-allday">
          <div className="cal-gutter faint">all-day</div>
          {dates.map((d) => (
            <div key={d} className="cal-allday-cell" onDoubleClick={() => openNewEvent(d, 0, 24 * 60, true)}>
              {allDay.filter((o) => o.date <= d && o.endDate >= d).map((o) => (
                <button key={o.key + d} className="cal-chip" onClick={() => openEditEvent(o.ev, occRef(o))} style={evStyle(o)}>
                  {o.ev.recurrence && <Repeat size={10} />} {o.ev.title}
                </button>
              ))}
              {(due.get(d) ?? []).map((t) => <DueTask key={t.id} task={t} />)}
            </div>
          ))}
        </div>
      )}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-hours">
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="cal-hour faint">{h ? formatTime(atTime(t0, h * 60)).replace(":00", "") : ""}</div>
          ))}
        </div>
        <div
          className="cal-cols"
          ref={colsRef}
          onPointerDown={(e) => {
            if (e.button !== 0 || (e.target as HTMLElement).closest(".cal-event")) return;
            const { date, min } = pointToSlot(e.clientX, e.clientY);
            update({ kind: "create", date, from: snap(min - SNAP / 2), to: snap(min + SNAP / 2) });
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(TASK_MIME)) e.preventDefault();
          }}
          onDrop={(e) => {
            const id = e.dataTransfer.getData(TASK_MIME);
            const task = id ? getRecord("tasks", id) : undefined;
            if (!task) return;
            e.preventDefault();
            const { date, min } = pointToSlot(e.clientX, e.clientY);
            const start = atTime(date, snap(min));
            createEvent({ title: task.title, taskId: task.id, start, end: start + (task.estimateMin ?? 30) * 60_000 });
          }}
        >
          {dates.map((d) => {
            const items = layoutDay(timed.filter((o) => o.date === d || localDateOf(o.end - 1) === d).map((o) => ({ ...o, start: Math.max(o.start, atTime(d, 0)), end: Math.min(o.end, atTime(addDays(d, 1), 0)) })));
            return (
              <div key={d} className="cal-col" data-today={d === t0}>
                {Array.from({ length: 24 }, (_, h) => <div key={h} className="cal-slot" />)}
                {items.map((o) => {
                  const moving = drag?.kind === "move" && drag.occ.key === o.key;
                  const resizing = drag?.kind === "resize" && drag.occ.key === o.key;
                  if (moving && drag.moved && drag.date !== d) return null;
                  const top = moving && drag.moved ? drag.startMin : minutesOfDay(o.start);
                  const len = resizing ? drag.endMin - minutesOfDay(o.start) : (o.end - o.start) / 60_000;
                  const task = o.ev.taskId ? getRecord("tasks", o.ev.taskId) : undefined;
                  return (
                    <div
                      key={o.key}
                      className="cal-event"
                      data-task={!!task || undefined}
                      data-done={task && !isTaskOpen(task) ? "" : undefined}
                      data-dragging={moving || resizing || undefined}
                      style={{
                        top: (top / 60) * HOUR,
                        height: Math.max(18, (len / 60) * HOUR - 2),
                        left: `calc(${(o.col / o.cols) * 100}% + 2px)`,
                        width: `calc(${100 / o.cols}% - 4px)`,
                        ...evStyle(o),
                      }}
                      data-readonly={o.ev.calendarId ? "" : undefined}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        // Subscribed calendars are read-only: click opens details, no dragging.
                        if (o.ev.calendarId) return openEditEvent(o.ev, occRef(o));
                        const { min } = pointToSlot(e.clientX, e.clientY);
                        update({ kind: "move", occ: o, date: d, startMin: minutesOfDay(o.start), grab: min - minutesOfDay(o.start), moved: false });
                      }}
                    >
                      <div className="cal-event-title">
                        {task && <TaskCheck checked={task.status === "done"} priority={task.priority} onToggle={() => toggleTaskDone(task.id)} label="Complete task" />}
                        <span className="truncate">{o.ev.title}</span>
                        {o.ev.recurrence && <Repeat size={10} className="faint" />}
                      </div>
                      {len >= 40 && <div className="cal-event-time">{formatTime(o.start)} – {formatTime(o.end)}</div>}
                      {!o.ev.calendarId && <div
                        className="cal-resize"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          update({ kind: "resize", occ: o, endMin: minutesOfDay(o.start) + (o.end - o.start) / 60_000 });
                        }}
                      />}
                    </div>
                  );
                })}
                {drag?.kind === "move" && drag.moved && drag.date === d && !items.some((i) => i.key === drag.occ.key) && (
                  <div className="cal-event" data-dragging style={{ top: (drag.startMin / 60) * HOUR, height: ((drag.occ.end - drag.occ.start) / 3_600_000) * HOUR - 2, left: 2, right: 2 }}>
                    <div className="cal-event-title"><span className="truncate">{drag.occ.ev.title}</span></div>
                  </div>
                )}
                {drag?.kind === "create" && drag.date === d && (
                  <div className="cal-event cal-ghost" style={{ top: (Math.min(drag.from, drag.to) / 60) * HOUR, height: Math.max(12, (Math.abs(drag.to - drag.from) / 60) * HOUR) }}>
                    <div className="cal-event-time">{formatTime(atTime(d, Math.min(drag.from, drag.to)))} – {formatTime(atTime(d, Math.max(drag.from, drag.to)))}</div>
                  </div>
                )}
                {d === t0 && <div className="cal-now" style={{ top: (minutesOfDay(now) / 60) * HOUR }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DueTask({ task }: { task: Task }) {
  const done = !isTaskOpen(task);
  return (
    <div
      className="cal-chip cal-chip-task"
      data-done={done || undefined}
      draggable={!done}
      onDragStart={(e) => e.dataTransfer.setData(TASK_MIME, task.id)}
      onClick={() => (setSelection({ kind: "task", id: task.id }), useUi.setState({ inspectorOpen: true }))}
    >
      <TaskCheck checked={task.status === "done"} priority={task.priority} onToggle={() => toggleTaskDone(task.id)} label="Complete task" />
      <span className="truncate">{task.title}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Month

function MonthView({ day, onOpenDay }: { day: string; onOpenDay: (d: string) => void }) {
  const grid = monthGrid(day);
  const { occ, due } = useRangeData(grid[0]!, grid[41]!);
  const month = parseLocalDate(day).getMonth();
  const t0 = today();
  return (
    <div className="cal-month">
      {grid.slice(0, 7).map((d) => <div key={d} className="cal-month-dow faint">{DOW.format(parseLocalDate(d))}</div>)}
      {grid.map((d) => {
        const items = occ.filter((o) => o.date <= d && o.endDate >= d);
        const tasks = due.get(d) ?? [];
        const shown = [...items.map((o) => ({ kind: "ev" as const, o })), ...tasks.map((t) => ({ kind: "task" as const, t }))];
        return (
          <div
            key={d}
            className="cal-month-cell"
            data-other={parseLocalDate(d).getMonth() !== month || undefined}
            data-today={d === t0 || undefined}
            onDoubleClick={() => openNewEvent(d)}
          >
            <button className="cal-month-num" onClick={() => onOpenDay(d)}>{parseLocalDate(d).getDate()}</button>
            {shown.slice(0, 4).map((s) =>
              s.kind === "ev" ? (
                <button key={s.o.key} className="cal-month-ev" onClick={() => openEditEvent(s.o.ev, occRef(s.o))} style={evStyle(s.o)}>
                  <span className="cal-dot" />
                  {!s.o.ev.allDay && <span className="faint tabular">{formatTime(s.o.start)}</span>}
                  <span className="truncate">{s.o.ev.title}</span>
                </button>
              ) : (
                <DueTask key={s.t.id} task={s.t} />
              ),
            )}
            {shown.length > 4 && <button className="cal-more faint" onClick={() => onOpenDay(d)}>{shown.length - 4} more</button>}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tasks to schedule

function SchedulePanel() {
  const tasks = useData((s) => s.tables.tasks);
  const events = useData((s) => s.tables.events);
  const tv = useData((s) => s.versions.tasks);
  const ev = useData((s) => s.versions.events);
  const t0 = today();
  const list = useMemo(() => {
    const blocked = new Set<string>();
    for (const e of events.values()) if (!e.deletedAt && e.taskId && e.end > Date.now()) blocked.add(e.taskId);
    return [...tasks.values()]
      .filter((t) => !t.deletedAt && isTaskOpen(t) && !t.someday && !blocked.has(t.id) && (!t.dueDate || t.dueDate <= addDays(t0, 7)))
      .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || (a.priority || 9) - (b.priority || 9))
      .slice(0, 60);
  }, [tasks, events, tv, ev, t0]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="inspector-label" style={{ padding: "8px 12px 4px" }}>Drag onto the calendar to time-block</div>
      <div className="cal-panel-list">
        {list.map((t) => (
          <div key={t.id} className="cal-panel-task" draggable onDragStart={(e) => e.dataTransfer.setData(TASK_MIME, t.id)}>
            <TaskCheck checked={false} priority={t.priority} onToggle={() => toggleTaskDone(t.id)} label="Complete task" />
            <span className="truncate grow">{t.title}</span>
            {t.dueDate && <span className="chip" data-tone={t.dueDate < t0 ? "danger" : undefined}>{formatDueDate(t.dueDate, t0)}</span>}
            {t.estimateMin ? <span className="faint tabular" style={{ fontSize: "var(--text-xs)" }}>{t.estimateMin}m</span> : null}
          </div>
        ))}
        {!list.length && <div className="faint" style={{ padding: 12, fontSize: "var(--text-xs)" }}>Nothing left to schedule this week.</div>}
      </div>
    </>
  );
}

/** Moves/resizes an occurrence; for a recurring series, asks which occurrences to change. */
function changeTimes(o: Occurrence, start: number, end: number, label: string) {
  const ev = o.ev;
  if (!ev.recurrence) {
    patchRecord("events", ev.id, { start: ev.start + (start - o.start), end: ev.start + (start - o.start) + (end - start) }, label);
    return;
  }
  askScope(label === "Move event" ? "Move recurring event" : "Resize recurring event", (scope) => {
    if (scope === "all") patchRecord("events", ev.id, { start: ev.start + (start - o.start), end: ev.start + (start - o.start) + (end - start) }, label);
    else editOccurrence(ev, o.date, { start, end }, scope, o.start);
  });
}

// Remembered across day/week/month switches (each view remounts).
let lastPanelTab: "tasks" | "calendars" = "tasks";

function SidePanel() {
  const [tab, setTabState] = useState<"tasks" | "calendars">(lastPanelTab);
  const setTab = (t: "tasks" | "calendars") => {
    lastPanelTab = t;
    setTabState(t);
  };
  return (
    <aside className="cal-panel" aria-label="Calendar side panel">
      <div className="cal-panel-tabs">
        <Segmented label="Panel" value={tab} onChange={setTab} options={[{ value: "tasks", label: "To schedule" }, { value: "calendars", label: "Calendars" }]} />
      </div>
      {tab === "tasks" ? <SchedulePanel /> : <CalendarsPanel />}
    </aside>
  );
}
