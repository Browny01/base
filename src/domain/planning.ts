import { parseLocalDate } from "./dates";
import type { LocalDate, Task } from "./types";
import { isTaskOpen } from "./types";

export interface WorkHours {
  start: number;
  end: number;
  days: number[];
}

/**
 * Free working minutes on a date: the working window minus time covered by
 * timed events (overlaps merged). Task time blocks are not subtracted — they
 * are the plan, not a competing commitment.
 */
export function availableMinutes(date: LocalDate, hours: WorkHours, busy: Array<{ start: number; end: number }>): number {
  const d = parseLocalDate(date);
  if (!hours.days.includes(d.getDay())) return 0;
  const w0 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(hours.start / 60), hours.start % 60).getTime();
  const w1 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(hours.end / 60), hours.end % 60).getTime();
  if (w1 <= w0) return 0;
  const clipped = busy
    .map((b) => ({ start: Math.max(b.start, w0), end: Math.min(b.end, w1) }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
  let covered = 0;
  let curS = -1;
  let curE = -1;
  for (const b of clipped) {
    if (b.start > curE) {
      if (curE > curS) covered += curE - curS;
      curS = b.start;
      curE = b.end;
    } else curE = Math.max(curE, b.end);
  }
  if (curE > curS) covered += curE - curS;
  return Math.round((w1 - w0 - covered) / 60_000);
}

export const DEFAULT_ESTIMATE = 30;

/** Open tasks planned for `date` (for today, overdue and started tasks count too). */
export function plannedFor(tasks: Iterable<Task>, date: LocalDate, isToday: boolean): Task[] {
  const out: Task[] = [];
  for (const t of tasks) {
    if (t.deletedAt || !isTaskOpen(t) || t.someday) continue;
    const due = t.dueDate;
    const started = t.startDate && t.startDate <= date;
    if (isToday ? (due && due <= date) || started : due === date) out.push(t);
  }
  return out.sort((a, b) => (a.priority || 9) - (b.priority || 9) || a.sortKey - b.sortKey);
}

/** Total estimate in minutes; tasks without an estimate count as DEFAULT_ESTIMATE. */
export function workload(tasks: Task[]): { minutes: number; unestimated: number } {
  let minutes = 0;
  let unestimated = 0;
  for (const t of tasks) {
    if (t.estimateMin) minutes += t.estimateMin;
    else {
      minutes += DEFAULT_ESTIMATE;
      unestimated++;
    }
  }
  return { minutes, unestimated };
}
