import { addDays, parseLocalDate, toLocalDate } from "./dates";
import type { LocalDate } from "./types";

/** Monday-first weeks. */
export function startOfWeek(date: LocalDate): LocalDate {
  const d = parseLocalDate(date).getDay();
  return addDays(date, -((d + 6) % 7));
}

export function weekDates(date: LocalDate): LocalDate[] {
  const s = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

/** 6×7 grid of dates covering the month containing `date`. */
export function monthGrid(date: LocalDate): LocalDate[] {
  const d = parseLocalDate(date);
  const first = toLocalDate(new Date(d.getFullYear(), d.getMonth(), 1));
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function addMonths(date: LocalDate, n: number): LocalDate {
  const d = parseLocalDate(date);
  return toLocalDate(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

/** Local wall-clock time on a date → epoch ms (DST-correct: built from Y/M/D/h/m). */
export function atTime(date: LocalDate, minutes: number): number {
  const d = parseLocalDate(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(minutes / 60), minutes % 60).getTime();
}

/** Minutes since local midnight for an instant. */
export function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

export const localDateOf = (ts: number): LocalDate => toLocalDate(new Date(ts));

const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
export const formatTime = (ts: number) => TIME.format(new Date(ts));

export function formatDuration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}

export function formatClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Simple interval packing for overlapping timed events in a day column. */
export function layoutDay<T extends { start: number; end: number }>(items: T[]): Array<T & { col: number; cols: number }> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Array<T & { col: number; cols: number }> = [];
  let cluster: Array<T & { col: number; cols: number }> = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) c.cols = cols;
    out.push(...cluster);
    cluster = [];
  };
  for (const it of sorted) {
    if (it.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const used = new Set(cluster.filter((c) => c.end > it.start).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ ...it, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  flush();
  return out;
}
