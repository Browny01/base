import { addDays, parseLocalDate, toLocalDate } from "./dates";
import { startOfWeek } from "./calendar";
import type { Id, LocalDate, Project, TimeEntry } from "./types";

export type InsightPeriod = "day" | "week" | "month" | "quarter" | "year";

export const PERIODS: Array<{ id: InsightPeriod; label: string }> = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "year", label: "Year" },
];

export interface Range {
  from: LocalDate;
  to: LocalDate;
}

export function periodRange(p: InsightPeriod, date: LocalDate): Range {
  const d = parseLocalDate(date);
  switch (p) {
    case "day":
      return { from: date, to: date };
    case "week": {
      const from = startOfWeek(date);
      return { from, to: addDays(from, 6) };
    }
    case "month":
      return { from: toLocalDate(new Date(d.getFullYear(), d.getMonth(), 1)), to: toLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
    case "quarter": {
      const q = Math.floor(d.getMonth() / 3) * 3;
      return { from: toLocalDate(new Date(d.getFullYear(), q, 1)), to: toLocalDate(new Date(d.getFullYear(), q + 3, 0)) };
    }
    case "year":
      return { from: `${d.getFullYear()}-01-01`, to: `${d.getFullYear()}-12-31` };
  }
}

export function shiftPeriod(p: InsightPeriod, date: LocalDate, n: number): LocalDate {
  const d = parseLocalDate(periodRange(p, date).from);
  switch (p) {
    case "day":
      return addDays(date, n);
    case "week":
      return addDays(periodRange(p, date).from, 7 * n);
    case "month":
      return toLocalDate(new Date(d.getFullYear(), d.getMonth() + n, 1));
    case "quarter":
      return toLocalDate(new Date(d.getFullYear(), d.getMonth() + 3 * n, 1));
    case "year":
      return toLocalDate(new Date(d.getFullYear() + n, 0, 1));
  }
}

export function periodTitle(p: InsightPeriod, date: LocalDate): string {
  const { from, to } = periodRange(p, date);
  const f = parseLocalDate(from);
  switch (p) {
    case "day":
      return f.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    case "week":
      return `${f.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${parseLocalDate(to).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
    case "month":
      return f.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    case "quarter":
      return `Q${Math.floor(f.getMonth() / 3) + 1} ${f.getFullYear()}`;
    case "year":
      return String(f.getFullYear());
  }
}

/** Trend buckets inside a period: hours of a day are too fine, so a day shows the 7 days ending on it. */
export interface Bucket extends Range {
  label: string;
}

export function bucketsFor(p: InsightPeriod, date: LocalDate): Bucket[] {
  const { from, to } = periodRange(p, date);
  const out: Bucket[] = [];
  if (p === "day") {
    for (let i = 6; i >= 0; i--) {
      const d = addDays(date, -i);
      out.push({ from: d, to: d, label: parseLocalDate(d).toLocaleDateString(undefined, { weekday: "short" }) });
    }
  } else if (p === "week" || p === "month") {
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ from: d, to: d, label: p === "week" ? parseLocalDate(d).toLocaleDateString(undefined, { weekday: "short" }) : String(parseLocalDate(d).getDate()) });
  } else if (p === "quarter") {
    for (let d = startOfWeek(from); d <= to; d = addDays(d, 7)) out.push({ from: d < from ? from : d, to: addDays(d, 6) > to ? to : addDays(d, 6), label: parseLocalDate(d < from ? from : d).toLocaleDateString(undefined, { day: "numeric", month: "short" }) });
  } else {
    const y = parseLocalDate(from).getFullYear();
    for (let m = 0; m < 12; m++) out.push({ from: toLocalDate(new Date(y, m, 1)), to: toLocalDate(new Date(y, m + 1, 0)), label: new Date(y, m, 1).toLocaleDateString(undefined, { month: "short" }) });
  }
  return out;
}

/** Where in `buckets` a date falls (buckets are sorted and contiguous within the period). */
export function bucketIndex(buckets: Bucket[], date: LocalDate): number {
  let lo = 0, hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = buckets[mid]!;
    if (date < b.from) hi = mid - 1;
    else if (date > b.to) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export const rangeMs = (r: Range) => ({ t0: parseLocalDate(r.from).getTime(), t1: parseLocalDate(addDays(r.to, 1)).getTime() });

/** Milliseconds of `e` inside [t0, t1). */
export const clipMs = (e: Pick<TimeEntry, "start" | "end">, t0: number, t1: number, now: number) => Math.max(0, Math.min(e.end ?? now, t1) - Math.max(e.start, t0));

export type AllocationDim = "project" | "area" | "goal" | "skill";

export const ALLOCATION_DIMS: Array<{ id: AllocationDim; label: string }> = [
  { id: "project", label: "Projects" },
  { id: "area", label: "Areas" },
  { id: "goal", label: "Goals" },
  { id: "skill", label: "Skills" },
];

/** The key a time entry counts towards for a dimension, or null (untracked against it). */
export function allocationKey(e: TimeEntry, dim: AllocationDim, projects: Map<Id, Project>, tasks: Map<Id, { projectId?: Id | null; skillId?: Id | null }>): string | null {
  const projectId = e.projectId ?? (e.taskId ? tasks.get(e.taskId)?.projectId ?? null : null);
  const p = projectId ? projects.get(projectId) : undefined;
  switch (dim) {
    case "project":
      return projectId ? `project:${projectId}` : null;
    case "area":
      return p?.areaId ? `area:${p.areaId}` : null;
    case "goal": {
      const g = e.goalId ?? p?.goalId ?? null;
      return g ? `goal:${g}` : null;
    }
    case "skill": {
      const s = e.skillId ?? (e.taskId ? tasks.get(e.taskId)?.skillId ?? null : null);
      return s ? `skill:${s}` : null;
    }
  }
}

export interface AllocationRow {
  key: string;
  ms: number;
  actual: number;
  intended: number | null;
}

/**
 * Actual share of tracked time per key against the intended share. Shares are
 * of all tracked time in the period, so untracked-against-this-dimension time
 * shows up as "Other" instead of inflating everyone else.
 */
export function allocation(entries: Iterable<TimeEntry>, range: Range, dim: AllocationDim, ctx: { projects: Map<Id, Project>; tasks: Map<Id, { projectId?: Id | null; skillId?: Id | null }>; priorities: Record<string, number> }, now = Date.now()) {
  const { t0, t1 } = rangeMs(range);
  const by = new Map<string, number>();
  let total = 0;
  let other = 0;
  for (const e of entries) {
    if (e.deletedAt) continue;
    const ms = clipMs(e, t0, t1, now);
    if (!ms) continue;
    total += ms;
    const k = allocationKey(e, dim, ctx.projects, ctx.tasks);
    if (k) by.set(k, (by.get(k) ?? 0) + ms);
    else other += ms;
  }
  const prefix = `${dim}:`;
  for (const k of Object.keys(ctx.priorities)) if (k.startsWith(prefix) && !by.has(k)) by.set(k, 0);
  const rows: AllocationRow[] = [...by.entries()].map(([key, ms]) => ({
    key, ms, actual: total ? ms / total : 0, intended: ctx.priorities[key] != null ? ctx.priorities[key]! / 100 : null,
  }));
  rows.sort((a, b) => b.ms - a.ms || (b.intended ?? 0) - (a.intended ?? 0));
  return { rows, total, other };
}

export const hoursLabel = (ms: number) => {
  const h = ms / 3_600_000;
  if (h === 0) return "0 h";
  if (h < 1) return `${Math.round(ms / 60_000)} min`;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} h`;
};
