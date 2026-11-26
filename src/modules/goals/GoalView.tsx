import { useEffect, useMemo, useState } from "react";
import { Archive, FolderKanban, Link2, MoreHorizontal, Plus, Repeat, Target, Trash2, X } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import {
  checkInGoal, createGoal, createHabit, createProject, goalIndex, habitStatsIndex, patchRecord, projectProgress, useData,
} from "@/data/store";
import { childLevel, formatMetric, keyResultRatio, levelLabel, metricRatio, statusLabel } from "@/domain/goals";
import { describeSchedule } from "@/domain/habits";
import { formatDueDate, formatRelativeTime, toLocalDate, today } from "@/domain/dates";
import { newId } from "@/domain/ids";
import type { Goal, Id, KeyResult } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { ActivityList } from "@/app/shell/ActivityList";
import { ProgressBar } from "../projects/projectUi";
import { ProjectRing } from "../projects/ProjectRing";
import { categoryMenu, levelMenu, parentMenu, pctLabel, removeGoal, Ring, statusMenu, toggleArchive } from "./goalUi";

const COLORS = ["#7a68e0", "#2fa57a", "#d9822b", "#3497b8", "#c2569b", "#c9a227", "#5e7cf0", "#d4504a"];

export default function GoalView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const goal = useData((s) => s.tables.goals.get(id));
  useData((s) => s.versions.goals);
  useData((s) => s.versions.projects);
  useData((s) => s.versions.tasks);
  const index = goalIndex();
  const [name, setName] = useState(goal?.name ?? "");
  useEffect(() => setName(goal?.name ?? ""), [goal?.name]);

  if (!goal || goal.deletedAt) {
    return (
      <>
        <PaneHeader title="Goal" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={Target} title="Goal not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "goals" })}>All goals</Button>}>
            It may have been deleted.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  const ratio = index.progress.get(id) ?? null;
  const parent = goal.parentId ? useData.getState().tables.goals.get(goal.parentId) : undefined;
  const patch = (p: Partial<Goal>, label: string) => patchRecord("goals", id, p, label);

  return (
    <>
      <PaneHeader
        actions={
          <DropdownMenu
            align="end"
            trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
            items={[
              { type: "label", label: "Colour" },
              ...COLORS.map((c) => ({ label: c, checked: goal.color === c, onSelect: () => patch({ color: c }, "Set colour") })),
              { type: "separator" },
              { label: goal.archivedAt ? "Unarchive" : "Archive", icon: Archive, onSelect: () => toggleArchive(goal) },
              { label: "Delete goal", icon: Trash2, danger: true, onSelect: () => (removeGoal(id), navigate({ kind: "goals" })) },
            ]}
          />
        }
      />
      <div className="project-head">
        {goal.archivedAt && <div className="template-banner">Archived {formatRelativeTime(goal.archivedAt)}. Its history is kept.</div>}
        <input
          className="project-title"
          value={name}
          aria-label="Goal name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== goal.name && patch({ name: name.trim() }, "Rename goal")}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <div className="project-props">
          <DropdownMenu trigger={<button className="prop-btn"><Target strokeWidth={1.75} />{levelLabel(goal.level)}</button>} items={levelMenu(goal)} />
          <DropdownMenu trigger={<button className="prop-btn">{statusLabel(goal.status)}</button>} items={statusMenu(goal)} />
          <DropdownMenu trigger={<button className="prop-btn">{goal.category || <span className="placeholder">Category</span>}</button>} items={categoryMenu(goal)} />
          <DropdownMenu
            trigger={<button className="prop-btn"><span className="faint">Part of</span> {parent?.name ?? <span className="placeholder">Nothing</span>}</button>}
            items={parentMenu(goal)}
          />
          <label className="prop-btn">
            <span className="faint">Start</span>
            <input type="date" className="date-input" value={goal.startDate ?? ""} onChange={(e) => patch({ startDate: e.target.value || null }, "Set start date")} aria-label="Start date" />
          </label>
          <label className="prop-btn">
            <span className="faint">Target</span>
            <input type="date" className="date-input" value={goal.targetDate ?? ""} onChange={(e) => patch({ targetDate: e.target.value || null }, "Set target date")} aria-label="Target date" />
          </label>
          <span className="project-progress">
            <Ring ratio={ratio} color={goal.color} size={16} />
            <span className="tabular">{pctLabel(ratio)}</span>
          </span>
        </div>
      </div>
      <PaneBody scrollKey={scrollKey}>
        <div className="project-overview">
          <div className="goal-main">
            <Measure goal={goal} />
            <KeyResults goal={goal} />
            <SubGoals goal={goal} progress={index.progress} kids={index.childrenOf.get(id) ?? []} />
            <LinkedProjects goal={goal} />
            <LinkedHabits goal={goal} />
            <TextField label="Why this matters" placeholder="Your motivation — what changes when you get there?" value={goal.motivation} onSave={(v) => patch({ motivation: v }, "Edit motivation")} />
            <TextField label="Alternative pathways" placeholder="Other routes to the same outcome, if this one stalls." value={goal.pathways} onSave={(v) => patch({ pathways: v }, "Edit pathways")} />
            <TextField label="Notes" placeholder="Anything else." value={goal.notes} onSave={(v) => patch({ notes: v }, "Edit notes")} />
          </div>
          <aside className="project-side">
            <CheckIn goal={goal} />
            <div className="inspector-label" style={{ marginTop: "var(--space-6)" }}>History</div>
            <CheckInHistory goal={goal} />
            <div className="inspector-label" style={{ marginTop: "var(--space-6)" }}>Changes</div>
            <ActivityList entityId={goal.id} updatedAt={goal.updatedAt} />
          </aside>
        </div>
      </PaneBody>
    </>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="goal-section">
      <div className="goal-section-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function NumberInput({ value, onCommit, label, width = 90 }: { value: number; onCommit: (n: number) => void; label: string; width?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <input
      className="input tabular"
      inputMode="decimal"
      style={{ width }}
      aria-label={label}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        const n = Number(v);
        if (Number.isFinite(n) && n !== value) onCommit(n);
        else setV(String(value));
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Measure({ goal }: { goal: Goal }) {
  const m = goal.metric;
  if (!m) {
    return (
      <Section title="Measure">
        <div className="goal-empty">
          Qualitative goal — progress comes from key results, sub-goals and linked projects, and you record how it's going with check-ins.
          <Button size="sm" variant="secondary" onClick={() => patchRecord("goals", goal.id, { metric: { unit: "", baseline: 0, target: 100, current: 0 } }, "Track a number")}>
            Track a number
          </Button>
        </div>
      </Section>
    );
  }
  const set = (p: Partial<NonNullable<Goal["metric"]>>) => patchRecord("goals", goal.id, { metric: { ...m, ...p } }, "Edit measure");
  return (
    <Section title="Measure" action={<button className="home-more" onClick={() => patchRecord("goals", goal.id, { metric: null }, "Stop tracking a number")}>Remove</button>}>
      <div className="goal-metric">
        <div className="goal-metric-big tabular">{formatMetric(m.current, m.unit)} <span className="faint">of {formatMetric(m.target, m.unit)}</span></div>
        <ProgressBar ratio={metricRatio(m)} color={goal.color} />
        <div className="goal-metric-fields">
          <label>Baseline <NumberInput value={m.baseline} label="Baseline" onCommit={(baseline) => set({ baseline })} /></label>
          <label>Current <NumberInput value={m.current} label="Current value" onCommit={(current) => set({ current })} /></label>
          <label>Target <NumberInput value={m.target} label="Target value" onCommit={(target) => set({ target })} /></label>
          <label>Unit <input className="input" style={{ width: 80 }} defaultValue={m.unit} aria-label="Unit" placeholder="kg, $, books" onBlur={(e) => e.target.value !== m.unit && set({ unit: e.target.value.trim() })} /></label>
        </div>
      </div>
    </Section>
  );
}

function KeyResults({ goal }: { goal: Goal }) {
  const [name, setName] = useState("");
  const save = (krs: KeyResult[], label: string) => patchRecord("goals", goal.id, { keyResults: krs }, label);
  const add = () => {
    if (!name.trim()) return;
    save([...goal.keyResults, { id: newId(), name: name.trim(), baseline: 0, target: 1, current: 0, unit: "" }], "Add key result");
    setName("");
  };
  const upd = (id: Id, p: Partial<KeyResult>) => save(goal.keyResults.map((k) => (k.id === id ? { ...k, ...p } : k)), "Edit key result");
  return (
    <Section title="Key results">
      {goal.keyResults.map((kr) => (
        <div key={kr.id} className="kr-row">
          <input className="kr-name" defaultValue={kr.name} aria-label="Key result" onBlur={(e) => e.target.value.trim() && e.target.value !== kr.name && upd(kr.id, { name: e.target.value.trim() })} />
          <NumberInput value={kr.current} label={`${kr.name} current`} width={70} onCommit={(current) => upd(kr.id, { current })} />
          <span className="faint">/</span>
          <NumberInput value={kr.target} label={`${kr.name} target`} width={70} onCommit={(target) => upd(kr.id, { target })} />
          <span className="kr-progress"><ProgressBar ratio={keyResultRatio(kr)} color={goal.color} /></span>
          <span className="tabular faint kr-pct">{pctLabel(keyResultRatio(kr))}</span>
          <IconButton icon={X} size="sm" label="Remove key result" onClick={() => save(goal.keyResults.filter((k) => k.id !== kr.id), "Remove key result")} />
        </div>
      ))}
      <div className="milestone-add">
        <input className="input" placeholder="Add a key result, e.g. “Ship 4 client projects”" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} aria-label="New key result" />
        <IconButton icon={Plus} label="Add key result" onClick={add} />
      </div>
    </Section>
  );
}

function SubGoals({ goal, kids, progress }: { goal: Goal; kids: Goal[]; progress: Map<Id, number | null> }) {
  const [name, setName] = useState("");
  const list = kids.filter((c) => !c.deletedAt);
  const add = () => {
    if (!name.trim()) return;
    createGoal({ name, parentId: goal.id, level: childLevel(goal.level) });
    setName("");
  };
  return (
    <Section title="Sub-goals">
      {list.map((c) => (
        <button key={c.id} className="goal-link-row" onClick={() => navigate({ kind: "goal", id: c.id })}>
          <Ring ratio={progress.get(c.id) ?? null} color={c.color} size={14} />
          <span className="truncate grow">{c.name}</span>
          <span className="faint">{levelLabel(c.level)}</span>
          <span className="tabular faint">{pctLabel(progress.get(c.id))}</span>
        </button>
      ))}
      {goal.level !== "month" && (
        <div className="milestone-add">
          <input className="input" placeholder={`Add a ${levelLabel(childLevel(goal.level)).toLowerCase()}`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} aria-label="New sub-goal" />
          <IconButton icon={Plus} label="Add sub-goal" onClick={add} />
        </div>
      )}
    </Section>
  );
}

function LinkedProjects({ goal }: { goal: Goal }) {
  const projects = useData((s) => s.tables.projects);
  const pv = useData((s) => s.versions.projects);
  const tv = useData((s) => s.versions.tasks);
  const { linked, others } = useMemo(() => {
    const all = [...projects.values()].filter((p) => !p.deletedAt);
    return { linked: all.filter((p) => p.goalId === goal.id), others: all.filter((p) => p.goalId !== goal.id && p.status !== "cancelled") };
  }, [projects, pv, goal.id]); // eslint-disable-line react-hooks/exhaustive-deps
  void tv;
  return (
    <Section
      title="Projects"
      action={
        <DropdownMenu
          align="end"
          trigger={<button className="home-more"><Link2 size={12} /> Link project</button>}
          items={[
            { label: "New project for this goal", icon: Plus, onSelect: () => {
              const p = createProject({ name: goal.name, goalId: goal.id, targetDate: goal.targetDate });
              navigate({ kind: "project", id: p.id });
            } },
            ...(others.length ? [{ type: "separator" as const }] : []),
            ...others.map((p) => ({ label: p.name, onSelect: () => patchRecord("projects", p.id, { goalId: goal.id }, "Link project to goal") })),
          ]}
        />
      }
    >
      {linked.length ? linked.map((p) => {
        const prog = projectProgress(p.id);
        return (
          <div key={p.id} className="goal-link-row" onClick={() => navigate({ kind: "project", id: p.id })} role="button" tabIndex={0}>
            <ProjectRing projectId={p.id} color={p.color} size={14} />
            <span className="truncate grow">{p.name}</span>
            <span className="tabular faint">{prog.total ? `${prog.done}/${prog.total}` : "No tasks"}</span>
            <IconButton icon={X} size="sm" label={`Unlink ${p.name}`} onClick={(e) => (e.stopPropagation(), patchRecord("projects", p.id, { goalId: null }, "Unlink project"))} />
          </div>
        );
      }) : <div className="goal-empty"><FolderKanban size={14} strokeWidth={1.75} /> Link the projects that move this goal forward. Their progress counts towards it.</div>}
    </Section>
  );
}

function LinkedHabits({ goal }: { goal: Goal }) {
  const habits = useData((s) => s.tables.habits);
  useData((s) => s.versions.habits);
  useData((s) => s.versions.habitLogs);
  const stats = habitStatsIndex();
  const all = [...habits.values()].filter((h) => !h.deletedAt && !h.archivedAt);
  const linked = all.filter((h) => h.goalId === goal.id);
  const others = all.filter((h) => h.goalId !== goal.id);
  return (
    <Section
      title="Habits"
      action={
        <DropdownMenu
          align="end"
          trigger={<button className="home-more"><Link2 size={12} /> Link habit</button>}
          items={[
            { label: "New habit for this goal", icon: Plus, onSelect: () => {
              const h = createHabit({ name: "New habit", goalId: goal.id, color: goal.color });
              navigate({ kind: "habit", id: h.id });
            } },
            ...(others.length ? [{ type: "separator" as const }] : []),
            ...others.map((h) => ({ label: h.name, onSelect: () => patchRecord("habits", h.id, { goalId: goal.id }, "Link habit to goal") })),
          ]}
        />
      }
    >
      {linked.length ? linked.map((h) => {
        const s = stats.get(h.id);
        return (
          <div key={h.id} className="goal-link-row" onClick={() => navigate({ kind: "habit", id: h.id })} role="button" tabIndex={0}>
            <span className="tag-dot" style={{ background: h.color }} />
            <span className="truncate grow">{h.name}</span>
            <span className="faint">{describeSchedule(h.schedule)}</span>
            <span className="tabular faint">{s?.rate30 != null ? `${Math.round(s.rate30 * 100)}% · 30 d` : "—"}</span>
            <IconButton icon={X} size="sm" label={`Unlink ${h.name}`} onClick={(e) => (e.stopPropagation(), patchRecord("habits", h.id, { goalId: null }, "Unlink habit"))} />
          </div>
        );
      }) : <div className="goal-empty"><Repeat size={14} strokeWidth={1.75} /> Habits are the everyday side of a goal. Link the ones that support it.</div>}
    </Section>
  );
}

function TextField({ label, value, placeholder, onSave }: { label: string; value: string; placeholder: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Section title={label}>
      <textarea
        className="goal-text"
        rows={Math.max(2, v.split("\n").length)}
        value={v}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v !== value && onSave(v)}
      />
    </Section>
  );
}

function CheckIn({ goal }: { goal: Goal }) {
  const [note, setNote] = useState("");
  const [value, setValue] = useState("");
  const submit = () => {
    const n = value.trim() === "" ? null : Number(value);
    if (!note.trim() && n === null) return;
    if (n !== null && !Number.isFinite(n)) return;
    checkInGoal(goal.id, n, note);
    setNote("");
    setValue("");
  };
  return (
    <div className="goal-checkin">
      <div className="inspector-label">Check in</div>
      {goal.metric && (
        <input className="input tabular" inputMode="decimal" placeholder={`New value (now ${formatMetric(goal.metric.current, goal.metric.unit)})`} value={value} onChange={(e) => setValue(e.target.value)} aria-label="New value" />
      )}
      <textarea className="input goal-checkin-note" rows={3} placeholder="How is it going? What changed?" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Check-in note"
        onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && submit()} />
      <Button size="sm" variant="primary" onClick={submit} disabled={!note.trim() && !value.trim()}>Save check-in</Button>
    </div>
  );
}

function CheckInHistory({ goal }: { goal: Goal }) {
  const t = today();
  if (!goal.checkIns.length) return <div className="faint" style={{ fontSize: "var(--text-xs)" }}>No check-ins yet. They build a record of how this goal evolved.</div>;
  return (
    <ol className="checkins">
      {[...goal.checkIns].reverse().map((c) => (
        <li key={c.at}>
          <div className="checkin-meta faint">
            {formatDueDate(toLocalDate(new Date(c.at)), t)}
            {c.value !== null && goal.metric && <> · <span className="tabular">{formatMetric(c.value, goal.metric.unit)}</span></>}
          </div>
          {c.note && <div className="checkin-note">{c.note}</div>}
        </li>
      ))}
    </ol>
  );
}
