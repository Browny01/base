import { useEffect, useMemo, useState } from "react";
import { Archive, MoreHorizontal, Pause, Play, Repeat, Trash2 } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton, Segmented } from "@/design/ui";
import { habitLogIndex, habitStatsIndex, patchRecord, setHabitNote, setHabitValue, tapHabit, useData } from "@/data/store";
import { addDays, formatDueDate, parseLocalDate, today } from "@/domain/dates";
import { startOfWeek } from "@/domain/calendar";
import { describeSchedule, describeTarget, isMet, isScheduled, WEEKDAY_SHORT } from "@/domain/habits";
import { GOAL_CATEGORIES } from "@/domain/goals";
import type { Habit, HabitKind, HabitSchedule } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { ActivityList } from "@/app/shell/ActivityList";
import { deleteHabit, HabitCheck, pct, streakLabel, togglePause } from "./habitUi";
import { HabitTimer } from "./HabitsView";

const COLORS = ["#2fa57a", "#5e7cf0", "#d9822b", "#c2569b", "#3497b8", "#7a68e0", "#c9a227", "#d4504a"];
const KIND_LABEL: Record<HabitKind, string> = { boolean: "Yes / no", count: "Count", duration: "Duration" };

export default function HabitView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const habit = useData((s) => s.tables.habits.get(id));
  const goals = useData((s) => s.tables.goals);
  useData((s) => s.versions.goals);
  useData((s) => s.versions.habitLogs);
  const stats = habitStatsIndex().get(id);
  const logs = habitLogIndex().get(id);
  const [name, setName] = useState(habit?.name ?? "");
  useEffect(() => setName(habit?.name ?? ""), [habit?.name]);

  if (!habit || habit.deletedAt || !stats) {
    return (
      <>
        <PaneHeader title="Habit" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={Repeat} title="Habit not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "habits" })}>All habits</Button>}>
            It may have been deleted.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  const patch = (p: Partial<Habit>, label = "Edit habit") => patchRecord("habits", id, p, label);
  const t = today();
  const goal = habit.goalId ? goals.get(habit.goalId) : undefined;
  const sched = habit.schedule;

  return (
    <>
      <PaneHeader
        actions={
          <>
            {habit.kind === "duration" && <HabitTimer habit={habit} withLabel />}
            <DropdownMenu
              align="end"
              trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
              items={[
                { type: "label", label: "Colour" },
                ...COLORS.map((c) => ({ label: c, checked: habit.color === c, onSelect: () => patch({ color: c }, "Set colour") })),
                { type: "separator" },
                { label: habit.pausedAt ? "Resume" : "Pause", icon: habit.pausedAt ? Play : Pause, onSelect: () => togglePause(id) },
                { label: habit.archivedAt ? "Unarchive" : "Archive", icon: Archive, onSelect: () => patch({ archivedAt: habit.archivedAt ? null : Date.now() }, habit.archivedAt ? "Unarchive habit" : "Archive habit") },
                { label: "Delete habit", icon: Trash2, danger: true, onSelect: () => (deleteHabit(habit), navigate({ kind: "habits", view: "all" })) },
              ]}
            />
          </>
        }
      />
      <div className="project-head">
        {habit.pausedAt && <div className="template-banner">Paused since {formatDueDate(toDate(habit.pausedAt), t)} — paused days don't count against your streak.</div>}
        <div className="habit-title-row">
          <HabitCheck habit={habit} value={stats.valueToday} date={t} size={26} />
          <input
            className="project-title"
            value={name}
            aria-label="Habit name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== habit.name && patch({ name: name.trim() }, "Rename habit")}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </div>
        <div className="habit-stats">
          <Stat label="Current streak" value={streakLabel(stats.streak, stats.unit)} />
          <Stat label="Best streak" value={streakLabel(stats.best, stats.unit)} />
          <Stat label="Last 30 days" value={pct(stats.rate30)} />
          <Stat label="Last 90 days" value={pct(stats.rate90)} />
          <Stat label="Times done" value={String(stats.total)} />
        </div>
      </div>
      <PaneBody scrollKey={scrollKey}>
        <div className="project-overview">
          <div className="goal-main">
            <Heatmap habit={habit} />
            <section className="goal-section">
              <div className="goal-section-head"><h3>Settings</h3></div>
              <div className="habit-form">
                <div className="habit-form-row"><span>Type</span>
                  <Segmented<HabitKind> label="Habit type" value={habit.kind} onChange={(kind) => patch({ kind, target: kind === "boolean" ? 1 : habit.kind === "boolean" ? (kind === "duration" ? 20 : 3) : habit.target, unit: kind === "duration" ? "min" : kind === "count" ? habit.unit : "" })}
                    options={(Object.keys(KIND_LABEL) as HabitKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
                </div>
                {habit.kind !== "boolean" && (
                  <div className="habit-form-row"><span>Target per day</span>
                    <span className="habit-form-inline">
                      <input className="input tabular" style={{ width: 80 }} inputMode="numeric" defaultValue={habit.target} key={habit.target} aria-label="Daily target"
                        onBlur={(e) => {
                          const n = Math.round(Number(e.target.value));
                          if (Number.isFinite(n) && n > 0 && n !== habit.target) patch({ target: n });
                        }} />
                      {habit.kind === "duration" ? <span className="faint">minutes</span> : (
                        <input className="input" style={{ width: 110 }} defaultValue={habit.unit} placeholder="glasses, pages" aria-label="Unit" onBlur={(e) => e.target.value !== habit.unit && patch({ unit: e.target.value.trim() })} />
                      )}
                    </span>
                  </div>
                )}
                <div className="habit-form-row"><span>Schedule</span>
                  <Segmented<HabitSchedule["type"]> label="Schedule" value={sched.type}
                    onChange={(type) => patch({ schedule: type === "daily" ? { type } : type === "weekdays" ? { type, days: [1, 2, 3, 4, 5] } : { type, times: 3 } })}
                    options={[{ value: "daily", label: "Every day" }, { value: "weekdays", label: "On days" }, { value: "weekly", label: "Times a week" }]} />
                </div>
                {sched.type === "weekdays" && (
                  <div className="habit-form-row"><span>Days</span>
                    <div className="segmented" role="group" aria-label="Days">
                      {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                        <button key={d} type="button" aria-pressed={sched.days.includes(d)}
                          onClick={() => {
                            const days = sched.days.includes(d) ? sched.days.filter((x) => x !== d) : [...sched.days, d];
                            if (days.length) patch({ schedule: { type: "weekdays", days } });
                          }}>
                          {WEEKDAY_SHORT[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {sched.type === "weekly" && (
                  <div className="habit-form-row"><span>Times per week</span>
                    <input className="input tabular" style={{ width: 80 }} type="number" min={1} max={7} value={sched.times} aria-label="Times per week"
                      onChange={(e) => {
                        const n = Math.min(7, Math.max(1, Math.round(Number(e.target.value))));
                        if (Number.isFinite(n)) patch({ schedule: { type: "weekly", times: n } });
                      }} />
                  </div>
                )}
                {sched.type !== "weekly" && (
                  <div className="habit-form-row"><span>Rest days per week</span>
                    <span className="habit-form-inline">
                      <input className="input tabular" style={{ width: 80 }} type="number" min={0} max={6} value={habit.restDays} aria-label="Rest days per week"
                        onChange={(e) => {
                          const n = Math.min(6, Math.max(0, Math.round(Number(e.target.value))));
                          if (Number.isFinite(n)) patch({ restDays: n });
                        }} />
                      <span className="faint">missed days that won't break your streak</span>
                    </span>
                  </div>
                )}
                <div className="habit-form-row"><span>Reminder</span>
                  <span className="habit-form-inline">
                    <input type="time" className="input" style={{ width: 110 }} value={habit.reminderTime ?? ""} aria-label="Reminder time" onChange={(e) => patch({ reminderTime: e.target.value || null })} />
                    <span className="faint">on scheduled days, if not done yet, while Base is running</span>
                  </span>
                </div>
                <div className="habit-form-row"><span>Category</span>
                  <DropdownMenu
                    trigger={<button className="prop-btn">{habit.category || <span className="placeholder">None</span>}</button>}
                    items={[{ label: "None", checked: !habit.category, onSelect: () => patch({ category: "" }) }, ...GOAL_CATEGORIES.map((c) => ({ label: c, checked: habit.category === c, onSelect: () => patch({ category: c }) }))]}
                  />
                </div>
                <div className="habit-form-row"><span>Supports goal</span>
                  <DropdownMenu
                    trigger={<button className="prop-btn">{goal && !goal.deletedAt ? goal.name : <span className="placeholder">None</span>}</button>}
                    items={[
                      { label: "None", checked: !habit.goalId, onSelect: () => patch({ goalId: null }, "Unlink goal") },
                      ...[...goals.values()].filter((g) => !g.deletedAt && !g.archivedAt).map((g) => ({ label: g.name, checked: habit.goalId === g.id, onSelect: () => patch({ goalId: g.id }, "Link goal") })),
                    ]}
                  />
                </div>
              </div>
            </section>
            <section className="goal-section">
              <div className="goal-section-head"><h3>Notes</h3></div>
              <textarea className="goal-text" rows={3} defaultValue={habit.notes} placeholder="Why you're building this habit, cues, what makes it easier." aria-label="Habit notes"
                onBlur={(e) => e.target.value !== habit.notes && patch({ notes: e.target.value }, "Edit notes")} />
            </section>
          </div>
          <aside className="project-side">
            <div className="inspector-label">Last 14 days</div>
            <ol className="habit-log">
              {Array.from({ length: 14 }, (_, i) => addDays(t, -i)).map((d) => {
                const l = logs?.get(d);
                const met = isMet(habit, l?.value);
                const on = isScheduled(habit, d) || habit.schedule.type === "weekly";
                return (
                  <li key={d} data-off={!on || undefined}>
                    <button className="habit-log-day" onClick={() => tapHabit(id, d)} aria-pressed={met} aria-label={`Toggle ${d}`}>
                      <span className="habit-cell" data-met={met || undefined} data-partial={(!met && (l?.value ?? 0) > 0) || undefined} style={{ "--habit": habit.color } as React.CSSProperties} />
                    </button>
                    <span className="habit-log-date">{formatDueDate(d, t)}</span>
                    {habit.kind !== "boolean" && (
                      <input className="habit-log-value tabular" inputMode="numeric" defaultValue={l?.value || ""} key={`${d}:${l?.value ?? 0}`} placeholder="0" aria-label={`Value on ${d}`}
                        onBlur={(e) => {
                          const n = Math.max(0, Math.round(Number(e.target.value || 0)));
                          if (Number.isFinite(n) && n !== (l?.value ?? 0)) setHabitValue(id, d, n);
                        }} />
                    )}
                    <input className="habit-log-note" defaultValue={l?.note ?? ""} key={`n:${d}:${l?.id ?? ""}`} placeholder="Note" aria-label={`Note on ${d}`}
                      onBlur={(e) => e.target.value !== (l?.note ?? "") && setHabitNote(id, d, e.target.value)} />
                  </li>
                );
              })}
            </ol>
            <div className="inspector-label" style={{ marginTop: "var(--space-6)" }}>Changes</div>
            <ActivityList entityId={habit.id} updatedAt={habit.updatedAt} />
            <div className="faint" style={{ fontSize: "var(--text-xs)", marginTop: "var(--space-4)" }}>{describeSchedule(habit.schedule)} · {describeTarget(habit)}</div>
          </aside>
        </div>
      </PaneBody>
    </>
  );
}

const toDate = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="habit-stat-box">
      <div className="habit-stat-value tabular">{value}</div>
      <div className="faint habit-stat-label">{label}</div>
    </div>
  );
}

/** A year of history: one column per week, Monday at the top. Click a day to toggle it. */
function Heatmap({ habit }: { habit: Habit }) {
  const lv = useData((s) => s.versions.habitLogs);
  const t = today();
  const weeks = useMemo(() => {
    const start = addDays(startOfWeek(t), -52 * 7);
    return Array.from({ length: 53 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
  }, [t]);
  const logs = useMemo(() => habitLogIndex().get(habit.id), [habit.id, lv]); // eslint-disable-line react-hooks/exhaustive-deps
  const months: Array<{ col: number; label: string }> = [];
  weeks.forEach((w, i) => {
    const d = parseLocalDate(w[0]!);
    if (d.getDate() <= 7) months.push({ col: i, label: d.toLocaleDateString(undefined, { month: "short" }) });
  });
  return (
    <section className="goal-section">
      <div className="goal-section-head"><h3>History</h3></div>
      <div className="heatmap-wrap">
        <div className="heatmap-months" style={{ gridTemplateColumns: `repeat(${weeks.length}, var(--heat-cell))` }}>
          {months.map((m) => <span key={m.col} style={{ gridColumn: m.col + 1 }}>{m.label}</span>)}
        </div>
        <div className="heatmap" role="grid" aria-label={`${habit.name} history`} style={{ "--habit": habit.color } as React.CSSProperties}>
          {weeks.map((w, i) => (
            <div key={i} className="heatmap-col" role="row">
              {w.map((d) => {
                if (d > t) return <span key={d} className="heatmap-cell" data-future />;
                const v = logs?.get(d)?.value ?? 0;
                const heat = habit.kind === "boolean" ? (v ? 1 : 0) : Math.min(1, v / Math.max(1, habit.target));
                const on = isScheduled(habit, d) || habit.schedule.type === "weekly";
                return (
                  <button
                    key={d}
                    role="gridcell"
                    className="heatmap-cell"
                    data-off={!on || undefined}
                    data-today={d === t || undefined}
                    style={{ "--heat": heat } as React.CSSProperties}
                    aria-label={`${d}: ${v ? (habit.kind === "boolean" ? "done" : v) : "not done"}`}
                    title={`${formatDueDate(d, t)}${v ? ` · ${habit.kind === "boolean" ? "done" : v}` : ""}`}
                    onClick={() => tapHabit(habit.id, d)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
