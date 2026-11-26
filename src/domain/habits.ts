import { addDays, parseLocalDate, toLocalDate } from "./dates";
import { startOfWeek } from "./calendar";
import type { Habit, HabitSchedule, LocalDate } from "./types";

/**
 * Habit scheduling and statistics. Pure: callers pass the habit's logs as a
 * date → value map. Streak rules:
 *
 * - Daily / weekday habits count consecutive scheduled days that met the target.
 *   Up to `restDays` missed scheduled days per (Monday-first) week are rest days:
 *   they don't extend the streak and don't break it.
 * - "N times a week" habits count consecutive weeks that reached N.
 * - Today (or this week) never breaks a streak while it's still in progress.
 * - Days after a habit was paused are not scheduled.
 */

/** How far back statistics look. Older history stays in storage and on the heatmap. */
const HISTORY_DAYS = 800;

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function describeSchedule(s: HabitSchedule): string {
  if (s.type === "daily") return "Every day";
  if (s.type === "weekly") return `${s.times}× a week`;
  const days = [...s.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (days.length === 5 && !days.includes(0) && !days.includes(6)) return "Weekdays";
  if (days.length === 2 && days.includes(0) && days.includes(6)) return "Weekends";
  return days.map((d) => WEEKDAY_SHORT[d]).join(", ");
}

export function describeTarget(h: Pick<Habit, "kind" | "target" | "unit">): string {
  if (h.kind === "boolean") return "Done";
  if (h.kind === "duration") return `${h.target} min`;
  return `${h.target} ${h.unit || "times"}`.trim();
}

const dateOf = (ts: number) => toLocalDate(new Date(ts));

/** First day the habit counts from: its creation, or an earlier back-filled log. */
export function firstDay(h: Pick<Habit, "createdAt">, logs: Map<LocalDate, number>): LocalDate {
  let first = dateOf(h.createdAt);
  for (const [d, v] of logs) if (v > 0 && d < first) first = d;
  return first;
}

/** `start` bounds the habit's history (stats pass the first counted day); views omit it. */
export function isScheduled(h: Pick<Habit, "schedule" | "pausedAt" | "createdAt">, date: LocalDate, start?: LocalDate): boolean {
  if (start && date < start) return false;
  if (h.pausedAt && date >= dateOf(h.pausedAt)) return false;
  if (h.schedule.type === "weekdays") return h.schedule.days.includes(parseLocalDate(date).getDay());
  return true;
}

export const isMet = (h: Pick<Habit, "kind" | "target">, value: number | undefined) =>
  value !== undefined && value >= (h.kind === "boolean" ? 1 : Math.max(1, h.target));

export interface HabitStats {
  streak: number;
  best: number;
  /** Share of scheduled days (or weeks) met in the last 30 days, 0–1; null before any day counted. */
  rate30: number | null;
  rate90: number | null;
  /** Days that met the target, all time. */
  total: number;
  dueToday: boolean;
  doneToday: boolean;
  valueToday: number;
  /** Weekly habits: days met this week. */
  weekCount: number;
  /** "streak" unit for display. */
  unit: "day" | "week";
}

export function habitStats(h: Habit, logs: Map<LocalDate, number>, todayDate: LocalDate): HabitStats {
  const valueToday = logs.get(todayDate) ?? 0;
  const doneToday = isMet(h, logs.get(todayDate));
  let total = 0;
  for (const v of logs.values()) if (isMet(h, v)) total++;
  const first = firstDay(h, logs);
  const floor = addDays(todayDate, -HISTORY_DAYS);
  const start = first > floor ? first : floor;

  if (h.schedule.type === "weekly") {
    const times = Math.max(1, h.schedule.times);
    const thisWeek = startOfWeek(todayDate);
    const weeks: Array<{ week: LocalDate; met: boolean }> = [];
    let weekCount = 0;
    for (let w = startOfWeek(start); w <= thisWeek; w = addDays(w, 7)) {
      let n = 0;
      let active = false;
      for (let i = 0; i < 7; i++) {
        const d = addDays(w, i);
        if (d > todayDate) break;
        if (!isScheduled(h, d, first)) continue;
        active = true;
        if (isMet(h, logs.get(d))) n++;
      }
      if (w === thisWeek) weekCount = n;
      if (active) weeks.push({ week: w, met: n >= times });
    }
    // The current week only counts once it's met.
    const counted = weeks.length && weeks[weeks.length - 1]!.week === thisWeek && !weeks[weeks.length - 1]!.met ? weeks.slice(0, -1) : weeks;
    const { streak, best } = runs(counted.map((w) => w.met), () => false);
    const rate = (n: number) => {
      const last = counted.slice(-Math.ceil(n / 7));
      return last.length ? last.filter((w) => w.met).length / last.length : null;
    };
    return {
      streak, best, total, rate30: rate(30), rate90: rate(90), unit: "week",
      dueToday: isScheduled(h, todayDate, first) && weekCount < times && !doneToday, doneToday, valueToday, weekCount,
    };
  }

  const days: Array<{ met: boolean; week: LocalDate; date: LocalDate }> = [];
  for (let d = start; d <= todayDate; d = addDays(d, 1)) {
    if (!isScheduled(h, d, first)) continue;
    const met = isMet(h, logs.get(d));
    if (d === todayDate && !met) continue; // in progress
    days.push({ met, week: startOfWeek(d), date: d });
  }
  const misses = new Map<LocalDate, number>();
  const { streak, best } = runs(
    days.map((d) => d.met),
    (i) => {
      const wk = days[i]!.week;
      const n = (misses.get(wk) ?? 0) + 1;
      misses.set(wk, n);
      return n <= h.restDays;
    },
  );
  const rate = (n: number) => {
    const from = addDays(todayDate, -(n - 1));
    const window = days.filter((d) => d.date >= from);
    return window.length ? window.filter((d) => d.met).length / window.length : null;
  };
  return {
    streak, best, total, rate30: rate(30), rate90: rate(90), unit: "day",
    dueToday: isScheduled(h, todayDate, first) && !doneToday, doneToday, valueToday, weekCount: 0,
  };
}

/** Longest and trailing run of `true`, where `forgive(i)` lets a miss pass without breaking. */
function runs(seq: boolean[], forgive: (i: number) => boolean) {
  let run = 0;
  let best = 0;
  for (let i = 0; i < seq.length; i++) {
    if (seq[i]) run++;
    else if (!forgive(i)) run = 0;
    if (run > best) best = run;
  }
  return { streak: run, best };
}

/** Next value when the habit is tapped on a day: toggle for boolean, +1 / +target for others. */
export function nextTapValue(h: Pick<Habit, "kind" | "target">, current: number): number {
  if (h.kind === "boolean") return current >= 1 ? 0 : 1;
  if (h.kind === "count") return current >= h.target ? 0 : current + 1;
  return current >= h.target ? 0 : h.target;
}
