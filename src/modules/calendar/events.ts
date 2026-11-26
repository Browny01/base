import type { CalendarEvent, LocalDate } from "@/domain/types";
import { occurrencesBetween } from "@/domain/recurrence";
import { atTime, localDateOf, minutesOfDay } from "@/domain/calendar";
import { addDays } from "@/domain/dates";

/** One visible occurrence of an event (recurring events expand to many). */
export interface Occurrence {
  key: string;
  ev: CalendarEvent;
  date: LocalDate;
  /** Last day covered (all-day multi-day events). */
  endDate: LocalDate;
  start: number;
  end: number;
}

/**
 * Expands events into occurrences overlapping [from, to]. Recurring timed events
 * keep their wall-clock time on every date (9:00 stays 9:00 across DST changes).
 */
export function occurrences(events: Iterable<CalendarEvent>, from: LocalDate, to: LocalDate, hiddenCalendars?: ReadonlySet<string>): Occurrence[] {
  const out: Occurrence[] = [];
  for (const ev of events) {
    if (ev.deletedAt) continue;
    if (hiddenCalendars && ev.calendarId && hiddenCalendars.has(ev.calendarId)) continue;
    const firstDate = ev.allDay ? ev.date ?? localDateOf(ev.start) : localDateOf(ev.start);
    const lastDate = ev.allDay ? ev.endDate ?? firstDate : localDateOf(ev.end - 1);
    const spanDays = Math.round((new Date(lastDate).getTime() - new Date(firstDate).getTime()) / 86_400_000);
    const startMin = minutesOfDay(ev.start);
    const duration = ev.end - ev.start;
    const dates = ev.recurrence ? occurrencesBetween(ev.recurrence, firstDate, addDays(from, -spanDays), to, 500, ev.exdates ?? []) : [firstDate];
    for (const d of dates) {
      const end = addDays(d, spanDays);
      if (end < from || d > to) continue;
      const start = ev.allDay ? atTime(d, 0) : atTime(d, startMin);
      out.push({ key: `${ev.id}:${d}`, ev, date: d, endDate: end, start, end: ev.allDay ? atTime(addDays(end, 1), 0) : start + duration });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
