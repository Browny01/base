import type { LocalDate } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

export function toLocalDate(d: Date): LocalDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(now = new Date()): LocalDate {
  return toLocalDate(now);
}

/** Adds calendar days in local time (DST-safe: works on Y/M/D, not milliseconds). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return toLocalDate(new Date(y, m - 1, d + days));
}

export function parseLocalDate(date: LocalDate): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

/** Next Monday strictly after `date`. */
export function nextWeek(date: LocalDate): LocalDate {
  const day = parseLocalDate(date).getDay();
  return addDays(date, ((8 - day) % 7) || 7);
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const SHORT = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const LONG = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

/** Compact relative label used in lists: Today, Tomorrow, Yesterday, Fri, 12 Mar. */
export function formatDueDate(date: LocalDate, now = today()): string {
  if (date === now) return "Today";
  if (date === addDays(now, 1)) return "Tomorrow";
  if (date === addDays(now, -1)) return "Yesterday";
  const d = parseLocalDate(date);
  const diff = Math.round((d.getTime() - parseLocalDate(now).getTime()) / 86_400_000);
  if (diff > 1 && diff < 7) return WEEKDAY.format(d);
  return SHORT.format(d);
}

export function formatLongDate(d = new Date()): string {
  return LONG.format(d);
}

const RTF = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });

export function formatRelativeTime(ts: number, now = Date.now()): string {
  const s = Math.round((ts - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return "just now";
  if (abs < 3600) return RTF.format(Math.round(s / 60), "minute");
  if (abs < 86_400) return RTF.format(Math.round(s / 3600), "hour");
  if (abs < 86_400 * 7) return RTF.format(Math.round(s / 86_400), "day");
  return SHORT.format(new Date(ts));
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}
