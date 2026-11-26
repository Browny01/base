import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { Button, Dialog, DropdownMenu, IconButton, Segmented, TaskCheck } from "@/design/ui";
import { completeRoutine, getRecord, patchRecord, softDelete, useData } from "@/data/store";
import { newId } from "@/domain/ids";
import { formatClock } from "@/domain/calendar";
import type { Routine, RoutineStep } from "@/domain/types";
import { toast } from "@/state/toasts";

export const TIME_LABEL = { morning: "Morning", midday: "Midday", evening: "Evening", anytime: "Any time" } as const;

const step = (title: string, minutes: number | null = null): RoutineStep => ({ id: newId(), title, minutes, habitId: null });

export const ROUTINE_TEMPLATES: Array<{ id: string; label: string; make: () => Partial<Routine> & { name: string } }> = [
  { id: "morning", label: "Morning", make: () => ({ name: "Morning routine", timeOfDay: "morning", steps: [step("Drink a glass of water", 1), step("Stretch", 5), step("Review today's plan", 5), step("Pick the one thing that matters most", 2)] }) },
  { id: "evening", label: "Evening", make: () => ({ name: "Evening routine", timeOfDay: "evening", steps: [step("Tidy up for tomorrow", 10), step("Write in the journal", 10), step("Screens off", null), step("Read", 20)] }) },
  { id: "study", label: "Study", make: () => ({ name: "Study session", timeOfDay: "anytime", steps: [step("Clear the desk and silence notifications", 2), step("Review last session's notes", 10), step("Focused study", 45), step("Summarise what you learned", 10)] }) },
  { id: "weekly", label: "Weekly review", make: () => ({ name: "Weekly review", timeOfDay: "anytime", steps: [step("Process the inbox to zero", 15), step("Review last week's calendar", 5), step("Review active projects", 15), step("Check in on goals", 10), step("Plan next week", 15), step("Write the weekly review", 10)] }) },
];

/** Edit a routine's name, time of day and steps. Changes save as you go. */
export function RoutineEditor({ routineId, onClose }: { routineId: string; onClose: () => void }) {
  const r = useData((s) => s.tables.routines.get(routineId));
  const habits = useData((s) => s.tables.habits);
  useData((s) => s.versions.habits);
  const [name, setName] = useState(r?.name ?? "");
  if (!r) return null;
  const save = (p: Partial<Routine>, label = "Edit routine") => patchRecord("routines", routineId, p, label);
  const setSteps = (steps: RoutineStep[], label = "Edit routine") => save({ steps }, label);
  const upd = (id: string, p: Partial<RoutineStep>) => setSteps(r.steps.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...r.steps];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setSteps(next, "Reorder steps");
  };
  const activeHabits = [...habits.values()].filter((h) => !h.deletedAt && !h.archivedAt);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit routine"
      className="routine-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={() => {
            softDelete("routines", [routineId], "Delete routine");
            onClose();
            toast({ title: `Deleted “${r.name}”`, action: { label: "Undo", run: () => patchRecord("routines", routineId, { deletedAt: null }, "Restore routine") } });
          }}><Trash2 strokeWidth={1.75} /> Delete</Button>
          <span className="grow" />
          <Button variant="primary" onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="routine-editor">
        <input className="input routine-name" value={name} aria-label="Routine name" onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== r.name && save({ name: name.trim() }, "Rename routine")} />
        <Segmented<Routine["timeOfDay"]> label="Time of day" value={r.timeOfDay} onChange={(timeOfDay) => save({ timeOfDay })}
          options={(Object.keys(TIME_LABEL) as Routine["timeOfDay"][]).map((k) => ({ value: k, label: TIME_LABEL[k] }))} />
        <ol className="routine-steps-edit">
          {r.steps.map((s, i) => (
            <li key={s.id}>
              <span className="faint tabular routine-step-n">{i + 1}</span>
              <input className="input grow" defaultValue={s.title} placeholder="Step" aria-label={`Step ${i + 1}`} onBlur={(e) => e.target.value !== s.title && upd(s.id, { title: e.target.value })} />
              <input className="input tabular" style={{ width: 64 }} inputMode="numeric" defaultValue={s.minutes ?? ""} placeholder="min" aria-label={`Step ${i + 1} minutes`}
                onBlur={(e) => {
                  const n = e.target.value.trim() ? Math.max(0, Math.round(Number(e.target.value))) : null;
                  if (n === null || Number.isFinite(n)) upd(s.id, { minutes: n || null });
                }} />
              <DropdownMenu
                align="end"
                trigger={<button className="prop-btn routine-habit-btn">{(s.habitId && habits.get(s.habitId)?.name) || <span className="placeholder">Log habit</span>}</button>}
                items={[
                  { label: "No habit", checked: !s.habitId, onSelect: () => upd(s.id, { habitId: null }) },
                  ...activeHabits.map((h) => ({ label: h.name, checked: s.habitId === h.id, onSelect: () => upd(s.id, { habitId: h.id }) })),
                ]}
              />
              <IconButton icon={ArrowUp} size="sm" label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton icon={ArrowDown} size="sm" label="Move down" disabled={i === r.steps.length - 1} onClick={() => move(i, 1)} />
              <IconButton icon={X} size="sm" label="Remove step" onClick={() => setSteps(r.steps.filter((x) => x.id !== s.id), "Remove step")} />
            </li>
          ))}
        </ol>
        <Button size="sm" variant="ghost" onClick={() => setSteps([...r.steps, step("")], "Add step")}><Plus strokeWidth={1.75} /> Add step</Button>
      </div>
    </Dialog>
  );
}

/** Run through a routine step by step. Finishing logs linked habits. */
export function RoutineRunner({ routineId, onClose }: { routineId: string; onClose: () => void }) {
  const r = useMemo(() => getRecord("routines", routineId), [routineId]);
  const [done, setDone] = useState<Set<string>>(() => new Set());
  const current = r?.steps.find((s) => !done.has(s.id));
  const [stepStart, setStepStart] = useState(() => Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => setStepStart(Date.now()), [current?.id]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!r) return null;
  const toggle = (id: string) => setDone((d) => {
    const n = new Set(d);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const finish = () => {
    completeRoutine(routineId, [...done]);
    toast({ title: `${r.name} complete`, description: `${done.size} of ${r.steps.length} steps`, tone: "success" });
    onClose();
  };
  const left = current?.minutes ? current.minutes * 60_000 - (now - stepStart) : null;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={r.name}
      className="routine-dialog"
      footer={
        <>
          <span className="faint tabular" style={{ fontSize: "var(--text-xs)" }}>{done.size}/{r.steps.length} done</span>
          <span className="grow" />
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={finish} disabled={!done.size}>Finish routine</Button>
        </>
      }
    >
      <ol
        className="routine-run"
        onKeyDown={(e) => {
          if (e.key === "Enter" && current && !(e.target instanceof HTMLButtonElement)) toggle(current.id);
        }}
      >
        {r.steps.map((s) => (
          <li key={s.id} data-current={s.id === current?.id || undefined} data-done={done.has(s.id) || undefined}>
            <TaskCheck checked={done.has(s.id)} onToggle={() => toggle(s.id)} label={s.title || "Step"} />
            <span className="grow">{s.title || "Untitled step"}</span>
            {s.id === current?.id && left !== null ? (
              <span className="tabular routine-countdown" data-over={left < 0 || undefined}>{left >= 0 ? formatClock(left) : `+${formatClock(-left)}`}</span>
            ) : (
              s.minutes && <span className="faint tabular">{s.minutes} min</span>
            )}
          </li>
        ))}
      </ol>
      {!current && <div className="routine-all-done">All steps done.</div>}
    </Dialog>
  );
}
