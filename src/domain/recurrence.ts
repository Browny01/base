import { addDays, parseLocalDate, toLocalDate } from "./dates";
import type { LocalDate, Recurrence } from "./types";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function addMonthsClamped(date: LocalDate, months: number, day: number): LocalDate {
  const d = parseLocalDate(date);
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last)); // 31st → last day of shorter months
  return toLocalDate(target);
}

/**
 * The first occurrence strictly after `after`, anchored on `anchor` (the series start).
 * Works on calendar dates only, so daylight-saving changes never shift a date.
 */
export function nextOccurrence(rule: Recurrence, anchor: LocalDate, after: LocalDate): LocalDate {
  const n = Math.max(1, Math.floor(rule.interval || 1));
  const a = parseLocalDate(anchor);
  switch (rule.freq) {
    case "daily": {
      const diff = Math.round((parseLocalDate(after).getTime() - a.getTime()) / 86_400_000);
      const steps = diff < 0 ? 0 : Math.floor(diff / n) + 1;
      return addDays(anchor, steps * n);
    }
    case "weekly": {
      const days = rule.byWeekday?.length ? [...rule.byWeekday].sort() : [a.getDay()];
      // Week index relative to the anchor's week (weeks start Sunday here).
      const anchorWeekStart = addDays(anchor, -a.getDay());
      let cursor = addDays(after, 1);
      for (let i = 0; i < 7 * n * 2 + 7; i++) {
        const c = parseLocalDate(cursor);
        const weeks = Math.floor(Math.round((c.getTime() - parseLocalDate(anchorWeekStart).getTime()) / 86_400_000) / 7);
        if (cursor >= anchor && weeks % n === 0 && days.includes(c.getDay())) return cursor;
        cursor = addDays(cursor, 1);
      }
      return addDays(after, 7 * n);
    }
    case "monthly": {
      const day = a.getDate();
      for (let k = 0; ; k += n) {
        const c = addMonthsClamped(anchor, k, day);
        if (c > after) return c;
      }
    }
    case "yearly": {
      const day = a.getDate();
      for (let k = 0; ; k += 12 * n) {
        const c = addMonthsClamped(anchor, k, day);
        if (c > after) return c;
      }
    }
  }
}

/**
 * Occurrence dates in [from, to] for a series starting at `anchor`, honouring
 * `until`, `count` and removed dates.
 */
export function occurrencesBetween(
  rule: Recurrence,
  anchor: LocalDate,
  from: LocalDate,
  to: LocalDate,
  limit = 500,
  exdates: readonly LocalDate[] = [],
): LocalDate[] {
  const out: LocalDate[] = [];
  const end = rule.until && rule.until < to ? rule.until : to;
  const skip = new Set(exdates);
  if (rule.count) {
    // Counted series must be walked from the start.
    let cur = anchor;
    for (let n = 0; n < rule.count && cur <= end && out.length < limit; n++) {
      if (cur >= from && !skip.has(cur)) out.push(cur);
      cur = nextOccurrence(rule, anchor, cur);
    }
    return out;
  }
  let cur = anchor >= from ? anchor : nextOccurrence(rule, anchor, addDays(from, -1));
  if (cur < anchor) cur = anchor;
  while (cur <= end && out.length < limit) {
    if (cur >= from && !skip.has(cur)) out.push(cur);
    cur = nextOccurrence(rule, anchor, cur);
  }
  return out;
}

export function describeRecurrence(rule: Recurrence | null | undefined): string {
  if (!rule) return "Doesn't repeat";
  const n = rule.interval || 1;
  const every = (unit: string) => (n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`);
  let s: string;
  switch (rule.freq) {
    case "daily":
      s = n === 1 ? "Daily" : every("day");
      break;
    case "weekly": {
      const days = rule.byWeekday ?? [];
      if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d)) && n === 1) s = "Every weekday";
      else s = (n === 1 ? "Weekly" : every("week")) + (days.length ? ` on ${days.map((d) => WEEKDAYS[d]).join(", ")}` : "");
      break;
    }
    case "monthly":
      s = n === 1 ? "Monthly" : every("month");
      break;
    case "yearly":
      s = n === 1 ? "Yearly" : every("year");
      break;
  }
  if (rule.until) s += ` until ${rule.until}`;
  else if (rule.count) s += `, ${rule.count} times`;
  return rule.from === "completion" ? `${s} after completion` : s;
}
