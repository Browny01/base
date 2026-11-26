import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, Plus, Repeat, Sunrise, Sunset, Sun, Clock, ListChecks, Timer } from "lucide-react";
import { Button, ContextMenu, EmptyState, Kbd, Segmented } from "@/design/ui";
import {
  createHabit, createRoutine, habitLogIndex, habitStatsIndex, runningEntry, setHabitValue, startTimer, stopTimer, tapHabit, useData,
} from "@/data/store";
import { addDays, parseLocalDate, today } from "@/domain/dates";
import { describeSchedule, describeTarget, isMet, isScheduled } from "@/domain/habits";
import type { Habit, Routine } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import type { HabitsView as View } from "@/app/routes";
import { HabitCheck, pct, streakLabel } from "./habitUi";
import { ROUTINE_TEMPLATES, RoutineEditor, RoutineRunner, TIME_LABEL } from "./Routines";

export function useHabits() {
  const habits = useData((s) => s.tables.habits);
  const hv = useData((s) => s.versions.habits);
  useData((s) => s.versions.habitLogs);
  return { habits, hv, stats: habitStatsIndex(), logs: habitLogIndex() };
}

export default function HabitsView({ view, scrollKey }: { view: View; scrollKey: string }) {
  const [composing, setComposing] = useState(false);
  const { focused } = usePane();
  useEffect(() => {
    if (!focused || view === "routines") return;
    const onNew = (e: Event) => {
      e.preventDefault();
      setComposing(true);
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused, view]);

  return (
    <>
      <PaneHeader actions={view !== "routines" && <Button size="sm" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New habit <Kbd keys="c" /></Button>} />
      <div className="view-toolbar" role="tablist" aria-label="Habits">
        {([["today", "Today"], ["all", "All habits"], ["routines", "Routines"]] as Array<[View, string]>).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={view === id} className="view-tab" onClick={() => navigate({ kind: "habits", view: id })}>{label}</button>
        ))}
      </div>
      {composing && <HabitComposer onClose={() => setComposing(false)} />}
      <PaneBody scrollKey={scrollKey}>
        {view === "today" && <TodayHabits onNew={() => setComposing(true)} />}
        {view === "all" && <AllHabits onNew={() => setComposing(true)} />}
        {view === "routines" && <RoutinesList />}
      </PaneBody>
    </>
  );
}

function HabitComposer({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="composer">
      <Repeat size={15} strokeWidth={1.75} className="faint" />
      <input
        ref={ref}
        className="composer-input"
        placeholder="Habit name, e.g. “Read 20 minutes”"
        aria-label="New habit name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            createHabit(guessHabit(name));
            setName("");
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !name.trim() && onClose()}
      />
      <span className="composer-hint"><Kbd keys="enter" /> add</span>
    </div>
  );
}

/** "Read 20 minutes" → duration 20; "Drink 8 glasses" → count 8 glasses. Edit details on the habit page. */
export function guessHabit(name: string): Partial<Habit> & { name: string } {
  const m = name.match(/(\d+)\s*(min(?:ute)?s?|hours?|h)\b/i);
  if (m) {
    const n = Number(m[1]);
    return { name: name.trim(), kind: "duration", target: /^h/i.test(m[2]!) ? n * 60 : n, unit: "min" };
  }
  const c = name.match(/(\d+)\s+([a-z]+)/i);
  if (c && Number(c[1]) > 1) return { name: name.trim(), kind: "count", target: Number(c[1]), unit: c[2]! };
  return { name: name.trim() };
}

function last7(t: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
}

function TodayHabits({ onNew }: { onNew: () => void }) {
  const { habits, hv, stats, logs } = useHabits();
  const t = today();
  const days = last7(t);
  const list = useMemo(() => {
    const active = [...habits.values()].filter((h) => !h.deletedAt && !h.archivedAt && !h.pausedAt);
    const rank = (h: Habit) => {
      const s = stats.get(h.id);
      if (s?.dueToday) return 0;
      if (s?.doneToday) return 1;
      return 2;
    };
    return active.sort((a, b) => rank(a) - rank(b) || a.sortKey - b.sortKey);
  }, [habits, hv, stats]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = list.filter((h) => stats.get(h.id)?.dueToday).length;
  const done = list.filter((h) => stats.get(h.id)?.doneToday).length;

  if (!list.length) {
    return (
      <>
        <RoutinesNow />
        <EmptyState icon={Repeat} title="No habits yet" actions={<Button variant="secondary" onClick={onNew}><Plus strokeWidth={1.75} /> New habit</Button>}>
          Small, repeatable actions. Daily, on certain weekdays or a few times a week — yes/no, a count, or minutes.
        </EmptyState>
      </>
    );
  }
  return (
    <div className="habits">
      <RoutinesNow />
      <div className="habits-summary">
        <span className="tabular">{done}</span> done today{due ? <> · <span className="tabular">{due}</span> to go</> : " · all caught up"}
      </div>
      <div className="habit-grid" role="table" aria-label="Habits this week">
        <div className="habit-grid-row habit-grid-head" role="row">
          <span />
          {days.map((d) => (
            <span key={d} className="habit-day-head" data-today={d === t || undefined}>
              {parseLocalDate(d).toLocaleDateString(undefined, { weekday: "narrow" })}
              <span className="faint">{parseLocalDate(d).getDate()}</span>
            </span>
          ))}
          <span className="habit-col-label">Streak</span>
          <span className="habit-col-label">30 d</span>
        </div>
        {list.map((h) => {
          const s = stats.get(h.id)!;
          const hl = logs.get(h.id);
          return (
            <div key={h.id} className="habit-grid-row" role="row" data-done={s.doneToday || undefined}>
              <span className="habit-name-cell">
                <HabitCheck habit={h} value={s.valueToday} date={t} />
                <button className="habit-name" onClick={() => navigate({ kind: "habit", id: h.id })}>
                  <span className="truncate">{h.name}</span>
                  <span className="habit-sub faint truncate">
                    {describeTarget(h)} · {h.schedule.type === "weekly" ? `${s.weekCount}/${h.schedule.times} this week` : describeSchedule(h.schedule)}
                  </span>
                </button>
                {h.kind === "duration" && <HabitTimer habit={h} />}
              </span>
              {days.map((d) => <DayCell key={d} habit={h} date={d} value={hl?.get(d)?.value ?? 0} future={d > t} />)}
              <span className="habit-stat tabular">{streakLabel(s.streak, s.unit)}</span>
              <span className="habit-stat tabular faint">{pct(s.rate30)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DayCell({ habit, date, value, future }: { habit: Habit; date: string; value: number; future: boolean }) {
  const scheduled = isScheduled(habit, date) || habit.schedule.type === "weekly";
  const met = isMet(habit, value);
  const partial = !met && value > 0;
  const label = `${habit.name}, ${parseLocalDate(date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}: ${met ? "done" : value ? value : "not done"}`;
  return (
    <ContextMenu
      items={[
        { label: "Mark complete", onSelect: () => setHabitValue(habit.id, date, habit.kind === "boolean" ? 1 : habit.target) },
        { label: "Clear", onSelect: () => setHabitValue(habit.id, date, 0) },
      ]}
    >
      <button
        className="habit-cell"
        data-met={met || undefined}
        data-partial={partial || undefined}
        data-off={!scheduled || undefined}
        disabled={future}
        aria-label={label}
        aria-pressed={met}
        style={{ "--habit": habit.color } as React.CSSProperties}
        onClick={() => tapHabit(habit.id, date)}
      >
        {habit.kind !== "boolean" && value > 0 && !met ? <span className="tabular">{value}</span> : null}
      </button>
    </ContextMenu>
  );
}

/** Duration habits: a timer whose minutes are added to today's log when it stops. */
export function HabitTimer({ habit, withLabel }: { habit: Habit; withLabel?: boolean }) {
  useData((s) => s.versions.timeEntries);
  const running = runningEntry();
  const mine = running?.habitId === habit.id;
  return (
    <Button
      size="sm"
      variant={mine ? "primary" : "ghost"}
      aria-label={mine ? `Stop timer for ${habit.name}` : `Start timer for ${habit.name}`}
      onClick={(e) => {
        e.stopPropagation();
        if (mine) stopTimer();
        else startTimer({ habitId: habit.id, goalId: habit.goalId, note: habit.name });
      }}
    >
      {mine ? <Pause strokeWidth={1.75} /> : <Timer strokeWidth={1.75} />}
      {withLabel && (mine ? "Stop timer" : "Start timer")}
    </Button>
  );
}

function AllHabits({ onNew }: { onNew: () => void }) {
  const { habits, hv, stats } = useHabits();
  const [showArchived, setShowArchived] = useState(false);
  const list = useMemo(
    () => [...habits.values()].filter((h) => !h.deletedAt && !!h.archivedAt === showArchived).sort((a, b) => (a.category || "~").localeCompare(b.category || "~") || a.sortKey - b.sortKey),
    [habits, hv, showArchived], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <div className="habits">
      <div className="habits-toolbar">
        <Segmented<"active" | "archived"> label="Show" value={showArchived ? "archived" : "active"} onChange={(v) => setShowArchived(v === "archived")}
          options={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]} />
      </div>
      {!list.length ? (
        <EmptyState icon={Repeat} title={showArchived ? "No archived habits" : "No habits yet"} actions={!showArchived && <Button variant="secondary" onClick={onNew}><Plus strokeWidth={1.75} /> New habit</Button>} />
      ) : (
        <div className="projects-table habits-table" role="table" aria-label="All habits">
          <div className="projects-row projects-head habits-row" role="row">
            <span>Habit</span><span>Schedule</span><span>Streak</span><span>Best</span><span>30 days</span><span>90 days</span>
          </div>
          {list.map((h) => {
            const s = stats.get(h.id)!;
            return (
              <div key={h.id} role="row" className="projects-row habits-row" onClick={() => navigate({ kind: "habit", id: h.id })}>
                <span className="projects-name">
                  <span className="tag-dot" style={{ background: h.color }} />
                  <span className="truncate">{h.name}</span>
                  {h.pausedAt && <span className="chip"><Pause strokeWidth={1.75} /> Paused</span>}
                  {h.category && <span className="faint truncate" style={{ fontWeight: "var(--weight-regular)" }}>{h.category}</span>}
                </span>
                <span className="faint truncate">{describeSchedule(h.schedule)} · {describeTarget(h)}</span>
                <span className="tabular">{streakLabel(s.streak, s.unit)}</span>
                <span className="tabular faint">{streakLabel(s.best, s.unit)}</span>
                <span className="tabular">{pct(s.rate30)}</span>
                <span className="tabular faint">{pct(s.rate90)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Routines

const TIME_ICON = { morning: Sunrise, midday: Sun, evening: Sunset, anytime: Clock } as const;

function currentTimeOfDay(): Routine["timeOfDay"] {
  const h = new Date().getHours();
  return h < 11 ? "morning" : h < 17 ? "midday" : "evening";
}

function useRoutines() {
  const routines = useData((s) => s.tables.routines);
  const v = useData((s) => s.versions.routines);
  return useMemo(() => [...routines.values()].filter((r) => !r.deletedAt).sort((a, b) => a.sortKey - b.sortKey), [routines, v]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Routines for this part of the day, shown above today's habits. */
function RoutinesNow() {
  const routines = useRoutines();
  const [running, setRunning] = useState<string | null>(null);
  const t = today();
  const now = currentTimeOfDay();
  const list = routines.filter((r) => (r.timeOfDay === now || r.timeOfDay === "anytime") && r.steps.length);
  if (!list.length) return null;
  return (
    <div className="routines-now">
      {list.map((r) => {
        const Icon = TIME_ICON[r.timeOfDay];
        const done = r.completions.includes(t);
        return (
          <div key={r.id} className="routine-pill" data-done={done || undefined}>
            <Icon size={14} strokeWidth={1.75} style={{ color: r.color }} />
            <span className="truncate">{r.name}</span>
            <span className="faint tabular">{r.steps.length} steps</span>
            <Button size="sm" variant={done ? "ghost" : "secondary"} onClick={() => setRunning(r.id)}>
              <Play strokeWidth={1.75} /> {done ? "Run again" : "Start"}
            </Button>
          </div>
        );
      })}
      {running && <RoutineRunner routineId={running} onClose={() => setRunning(null)} />}
    </div>
  );
}

function RoutinesList() {
  const routines = useRoutines();
  const [editing, setEditing] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const t = today();
  const create = (tpl?: (typeof ROUTINE_TEMPLATES)[number]) => {
    const r = createRoutine(tpl ? tpl.make() : { name: "New routine" });
    setEditing(r.id);
  };
  return (
    <div className="habits">
      <div className="habits-toolbar">
        <Button size="sm" onClick={() => create()}><Plus strokeWidth={1.75} /> New routine</Button>
        <span className="faint" style={{ fontSize: "var(--text-xs)" }}>or start from</span>
        {ROUTINE_TEMPLATES.map((tpl) => <Button key={tpl.id} size="sm" variant="ghost" onClick={() => create(tpl)}>{tpl.label}</Button>)}
      </div>
      {!routines.length ? (
        <EmptyState icon={ListChecks} title="No routines yet">
          A routine is an ordered checklist you run through — a morning routine, an evening shutdown, a study session or your weekly review.
          Steps can log habits as you go.
        </EmptyState>
      ) : (
        <div className="routine-cards">
          {routines.map((r) => {
            const Icon = TIME_ICON[r.timeOfDay];
            const minutes = r.steps.reduce((a, s) => a + (s.minutes ?? 0), 0);
            const last = r.completions[r.completions.length - 1];
            return (
              <div key={r.id} className="routine-card">
                <button className="routine-card-main" onClick={() => setEditing(r.id)}>
                  <div className="routine-card-title"><Icon size={15} strokeWidth={1.75} style={{ color: r.color }} /> {r.name}</div>
                  <div className="faint routine-card-meta">
                    {TIME_LABEL[r.timeOfDay]} · {r.steps.length} {r.steps.length === 1 ? "step" : "steps"}{minutes ? ` · ${minutes} min` : ""}
                    {last ? ` · last run ${last === t ? "today" : last}` : ""}
                  </div>
                  <ol className="routine-card-steps">
                    {r.steps.slice(0, 4).map((s) => <li key={s.id} className="truncate">{s.title || "Untitled step"}</li>)}
                    {r.steps.length > 4 && <li className="faint">+{r.steps.length - 4} more</li>}
                  </ol>
                </button>
                <div className="routine-card-foot">
                  <span className="faint tabular">{r.completions.length} runs</span>
                  <Button size="sm" variant="secondary" disabled={!r.steps.length} onClick={() => setRunning(r.id)}><Play strokeWidth={1.75} /> Start</Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {editing && <RoutineEditor routineId={editing} onClose={() => setEditing(null)} />}
      {running && <RoutineRunner routineId={running} onClose={() => setRunning(null)} />}
    </div>
  );
}
