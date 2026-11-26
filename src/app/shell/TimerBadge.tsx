import { useEffect, useRef, useState } from "react";
import { Square, Target, Timer } from "lucide-react";
import { getRecord, runningEntry, stopTimer, useData } from "@/data/store";
import { notify } from "@/data/platform";
import { toast } from "@/state/toasts";
import { formatClock } from "@/domain/calendar";
import { setSelection, useUi } from "@/state/ui";

/** Re-renders every second while `active`; otherwise never (no idle timers). */
export function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Running timer in the tab strip: elapsed time, what it's for, one click to stop. */
export function TimerBadge() {
  useData((s) => s.versions.timeEntries);
  const entry = runningEntry();
  const now = useNow(!!entry);
  const finished = useRef<string | null>(null);
  const plannedEnd = entry?.plannedMin ? entry.start + entry.plannedMin * 60_000 : null;
  // Focus sessions end themselves at the planned length.
  useEffect(() => {
    if (!entry || !plannedEnd || now < plannedEnd || finished.current === entry.id) return;
    finished.current = entry.id;
    stopTimer(plannedEnd, { undoable: false, label: "Finish focus session" });
    void notify("Focus session complete", `${entry.plannedMin} minutes done. Take a short break.`);
    toast({ title: "Focus session complete", description: "Take a 5-minute break.", tone: "success" });
  }, [entry, plannedEnd, now]);
  if (!entry) return null;
  const task = entry.taskId ? getRecord("tasks", entry.taskId) : undefined;
  const project = entry.projectId ? getRecord("projects", entry.projectId) : undefined;
  const habit = entry.habitId ? getRecord("habits", entry.habitId) : undefined;
  const label = task?.title ?? habit?.name ?? project?.name ?? (entry.note || "Timer");
  return (
    <div className="timer-badge" role="timer" aria-label={`Timer running for ${label}`}>
      <button
        className="timer-badge-main"
        onClick={() => task && (setSelection({ kind: "task", id: task.id }), useUi.setState({ inspectorOpen: true }))}
        title={label}
      >
        {plannedEnd ? <Target size={13} strokeWidth={2} /> : <Timer size={13} strokeWidth={2} />}
        <span className="tabular">{plannedEnd ? formatClock(Math.max(0, plannedEnd - now)) : formatClock(now - entry.start)}</span>
        <span className="truncate timer-badge-label">{label}</span>
      </button>
      <button className="timer-badge-stop" aria-label="Stop timer" onClick={() => stopTimer()}>
        <Square size={10} fill="currentColor" strokeWidth={0} />
      </button>
    </div>
  );
}
