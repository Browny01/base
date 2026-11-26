import { Check } from "lucide-react";
import { getRecord, patchRecord, softDelete, tapHabit } from "@/data/store";
import { isMet } from "@/domain/habits";
import type { Habit } from "@/domain/types";
import { toast } from "@/state/toasts";
import { cx } from "@/design/ui";

/** The big check for today. Count and duration habits show progress as a ring. */
export function HabitCheck({ habit, value, date, size = 22 }: { habit: Habit; value: number; date: string; size?: number }) {
  const done = isMet(habit, value);
  const ratio = habit.kind === "boolean" ? (done ? 1 : 0) : Math.min(1, value / Math.max(1, habit.target));
  const r = size / 2 - 1.5;
  const c = 2 * Math.PI * r;
  const label = habit.kind === "boolean"
    ? `${habit.name}: ${done ? "done" : "not done"}`
    : `${habit.name}: ${value} of ${habit.target}${habit.kind === "duration" ? " minutes" : ""}`;
  return (
    <button
      type="button"
      className={cx("habit-check")}
      data-done={done || undefined}
      aria-pressed={done}
      aria-label={label}
      style={{ "--habit": habit.color, width: size, height: size } as React.CSSProperties}
      onClick={(e) => {
        e.stopPropagation();
        tapHabit(habit.id, date);
      }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill={done ? habit.color : "none"} stroke={habit.color} strokeOpacity={done ? 1 : 0.45} strokeWidth={1.5} />
        {!done && ratio > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={habit.color} strokeWidth={2} strokeDasharray={`${c * ratio} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      {done && <Check className="habit-check-mark" size={size * 0.55} strokeWidth={3} />}
    </button>
  );
}

export function deleteHabit(h: Habit) {
  softDelete("habits", [h.id], "Delete habit");
  toast({ title: `Deleted “${h.name}”`, action: { label: "Undo", run: () => patchRecord("habits", h.id, { deletedAt: null }, "Restore habit") } });
}

export function togglePause(id: string) {
  const h = getRecord("habits", id);
  if (h) patchRecord("habits", id, { pausedAt: h.pausedAt ? null : Date.now() }, h.pausedAt ? "Resume habit" : "Pause habit");
}

export function streakLabel(n: number, unit: "day" | "week") {
  return n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "—";
}

export const pct = (r: number | null | undefined) => (r == null ? "—" : `${Math.round(r * 100)}%`);
