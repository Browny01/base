/**
 * iCalendar (RFC 5545) import/export for calendar overlays and backups.
 * Pure string processing so it runs in tests, the browser and the desktop app.
 *
 * Supported: VEVENT with DTSTART/DTEND/DURATION (date, UTC, TZID, floating),
 * SUMMARY, DESCRIPTION, UID, RRULE (FREQ, INTERVAL, BYDAY, UNTIL, COUNT),
 * EXDATE, RECURRENCE-ID overrides, STATUS:CANCELLED.
 * Not supported (reported as warnings): BYSETPOS, BYMONTHDAY lists, ordinal BYDAY ("2MO").
 */
import { addDays, toLocalDate } from "./dates";
import type { CalendarEvent, LocalDate, Recurrence } from "./types";

export interface ParsedEvent {
  uid: string;
  title: string;
  notes: string;
  allDay: boolean;
  start: number;
  end: number;
  date: LocalDate | null;
  endDate: LocalDate | null;
  tz: string;
  recurrence: Recurrence | null;
  exdates: LocalDate[];
  /** Set when this VEVENT overrides one occurrence of another (RECURRENCE-ID). */
  overrides: { uid: string; date: LocalDate } | null;
}

export interface IcsParseResult {
  name: string | null;
  events: ParsedEvent[];
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Time zones

const WINDOWS_TZ: Record<string, string> = {
  "Pacific Standard Time": "America/Los_Angeles",
  "Mountain Standard Time": "America/Denver",
  "Central Standard Time": "America/Chicago",
  "Eastern Standard Time": "America/New_York",
  "GMT Standard Time": "Europe/London",
  "W. Europe Standard Time": "Europe/Berlin",
  "Romance Standard Time": "Europe/Paris",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "E. Australia Standard Time": "Australia/Brisbane",
  "Cen. Australia Standard Time": "Australia/Adelaide",
  "W. Australia Standard Time": "Australia/Perth",
  "New Zealand Standard Time": "Pacific/Auckland",
  "Tokyo Standard Time": "Asia/Tokyo",
  "India Standard Time": "Asia/Kolkata",
  "China Standard Time": "Asia/Shanghai",
  UTC: "UTC",
};

function validZone(tz: string): string | null {
  const z = WINDOWS_TZ[tz] ?? tz.replace(/^\/[^/]+\/[^/]+\//, ""); // strip "/mozilla.org/20050126_1/" style prefixes
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return null;
  }
}

/** Offset (ms) of `tz` from UTC at the instant `utc`. */
function zoneOffset(utc: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utc));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(utc / 1000) * 1000;
}

/** Wall-clock time in `tz` → epoch ms (correct across DST transitions). */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let ts = guess - zoneOffset(guess, tz);
  ts = guess - zoneOffset(ts, tz);
  return ts;
}

// ---------------------------------------------------------------------------
// Parsing

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n").filter(Boolean);
}

function parseLine(line: string): Prop | null {
  // NAME;PARAM=VAL;PARAM="quoted:val":VALUE
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [name, ...rawParams] = head.split(";");
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name!.toUpperCase(), params, value };
}

const unescapeText = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

interface DateValue {
  allDay: boolean;
  ts: number;
  date: LocalDate;
}

function parseDate(p: Prop, fallbackTz: string, warnings: string[]): DateValue | null {
  const v = p.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, Y, M, D, h, mi, sec, z] = m;
  const y = Number(Y), mo = Number(M), d = Number(D);
  if (p.params.VALUE === "DATE" || h === undefined) {
    const date = `${Y}-${M}-${D}`;
    return { allDay: true, ts: new Date(y, mo - 1, d).getTime(), date };
  }
  const H = Number(h), Mi = Number(mi), S = Number(sec ?? 0);
  let ts: number;
  if (z) ts = Date.UTC(y, mo - 1, d, H, Mi, S);
  else if (p.params.TZID) {
    const zone = validZone(p.params.TZID);
    if (!zone) warnings.push(`Unknown time zone "${p.params.TZID}" — used ${fallbackTz}`);
    ts = zone ? zonedToUtc(y, mo, d, H, Mi, S, zone) : new Date(y, mo - 1, d, H, Mi, S).getTime();
  } else ts = new Date(y, mo - 1, d, H, Mi, S).getTime(); // floating time = local
  return { allDay: false, ts, date: toLocalDate(new Date(ts)) };
}

function parseDuration(v: string): number {
  const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [, sign, w, d, h, mi, s] = m;
  const ms = ((Number(w ?? 0) * 7 + Number(d ?? 0)) * 86400 + Number(h ?? 0) * 3600 + Number(mi ?? 0) * 60 + Number(s ?? 0)) * 1000;
  return sign === "-" ? -ms : ms;
}

const BYDAY: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

export function parseRrule(v: string, warnings: string[], fallbackTz: string): Recurrence | null {
  const parts = Object.fromEntries(v.split(";").map((kv) => kv.split("=") as [string, string]));
  const FREQS: Record<string, Recurrence["freq"]> = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" };
  const freq = FREQS[parts.FREQ ?? ""];
  if (!freq) {
    warnings.push(`Unsupported repeat rule FREQ=${parts.FREQ}; imported as a single event`);
    return null;
  }
  const rule: Recurrence = { freq, interval: Math.max(1, Number(parts.INTERVAL ?? 1)), from: "due" };
  if (parts.BYDAY) {
    const days = parts.BYDAY.split(",");
    if (days.some((d) => /^[+-]?\d/.test(d))) warnings.push(`Repeat rule "${v}" uses ordinal weekdays; approximated`);
    if (freq === "weekly") rule.byWeekday = days.map((d) => BYDAY[d.replace(/^[+-]?\d+/, "")]!).filter((n) => n !== undefined);
  }
  if (parts.BYSETPOS || (parts.BYMONTHDAY && parts.BYMONTHDAY.includes(","))) warnings.push(`Repeat rule "${v}" is more complex than Base supports; approximated`);
  if (parts.UNTIL) {
    const u = parseDate({ name: "UNTIL", params: {}, value: parts.UNTIL }, fallbackTz, warnings);
    if (u) rule.until = u.date;
  }
  if (parts.COUNT) rule.count = Number(parts.COUNT);
  return rule;
}

export function parseIcs(text: string, fallbackTz = Intl.DateTimeFormat().resolvedOptions().timeZone): IcsParseResult {
  const warnings: string[] = [];
  const events: ParsedEvent[] = [];
  let name: string | null = null;
  let cur: Prop[] | null = null;
  let depth = 0; // nested components inside VEVENT (VALARM) are ignored
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      if (p.value.toUpperCase() === "VEVENT" && !cur) cur = [];
      else if (cur) depth++;
      continue;
    }
    if (p.name === "END") {
      if (cur && depth > 0) depth--;
      else if (cur && p.value.toUpperCase() === "VEVENT") {
        const ev = buildEvent(cur, fallbackTz, warnings);
        if (ev) events.push(ev);
        cur = null;
      }
      continue;
    }
    if (cur && depth === 0) cur.push(p);
    else if (!cur && p.name === "X-WR-CALNAME") name = unescapeText(p.value);
  }
  return { name, events, warnings: [...new Set(warnings)] };
}

function buildEvent(props: Prop[], tz: string, warnings: string[]): ParsedEvent | null {
  const one = (n: string) => props.find((p) => p.name === n);
  if (one("STATUS")?.value.toUpperCase() === "CANCELLED") return null;
  const dtstart = one("DTSTART");
  const start = dtstart && parseDate(dtstart, tz, warnings);
  if (!start) {
    warnings.push("Skipped an event without a start date");
    return null;
  }
  const dtend = one("DTEND");
  const dur = one("DURATION");
  let end = dtend ? parseDate(dtend, tz, warnings) : null;
  let endTs: number;
  let endDate: LocalDate | null = null;
  if (start.allDay) {
    // DTEND is exclusive for all-day events.
    const exclusive = end?.date ?? (dur ? toLocalDate(new Date(start.ts + parseDuration(dur.value))) : addDays(start.date, 1));
    endDate = addDays(exclusive, -1) < start.date ? start.date : addDays(exclusive, -1);
    endTs = new Date(addDays(endDate, 1) + "T00:00").getTime();
  } else {
    endTs = end ? end.ts : start.ts + (dur ? parseDuration(dur.value) : 3600_000);
    if (endTs <= start.ts) endTs = start.ts + 15 * 60_000;
    end = null;
  }
  const rrule = one("RRULE");
  const exdates: LocalDate[] = [];
  for (const p of props.filter((x) => x.name === "EXDATE")) {
    for (const v of p.value.split(",")) {
      const d = parseDate({ ...p, value: v }, tz, warnings);
      if (d) exdates.push(d.date);
    }
  }
  const rid = one("RECURRENCE-ID");
  const ridDate = rid ? parseDate(rid, tz, warnings) : null;
  const uid = one("UID")?.value ?? `${start.ts}-${one("SUMMARY")?.value ?? ""}`;
  return {
    uid,
    title: unescapeText(one("SUMMARY")?.value ?? "Untitled event"),
    notes: unescapeText(one("DESCRIPTION")?.value ?? ""),
    allDay: start.allDay,
    start: start.ts,
    end: endTs,
    date: start.allDay ? start.date : null,
    endDate,
    tz: dtstart.params.TZID ? (validZone(dtstart.params.TZID) ?? tz) : tz,
    recurrence: rrule ? parseRrule(rrule.value, warnings, tz) : null,
    exdates,
    overrides: ridDate ? { uid, date: ridDate.date } : null,
  };
}

// ---------------------------------------------------------------------------
// Export

const escapeText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** Folds content lines at 75 octets as RFC 5545 requires. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const utcStamp = (ts: number) => new Date(ts).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateStamp = (d: LocalDate) => d.replace(/-/g, "");
const DAYCODE = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export function exportIcs(events: CalendarEvent[], name = "Base"): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Base//Base Calendar//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${escapeText(name)}`];
  const now = utcStamp(Date.now());
  for (const e of events) {
    if (e.deletedAt) continue;
    lines.push("BEGIN:VEVENT", `UID:${e.externalUid ?? `${e.id}@base.local`}`, `DTSTAMP:${now}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateStamp(e.date!)}`, `DTEND;VALUE=DATE:${dateStamp(addDays(e.endDate ?? e.date!, 1))}`);
    } else {
      lines.push(`DTSTART:${utcStamp(e.start)}`, `DTEND:${utcStamp(e.end)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.notes) lines.push(`DESCRIPTION:${escapeText(e.notes)}`);
    if (e.recurrence) {
      const r = e.recurrence;
      let rule = `FREQ=${r.freq.toUpperCase()};INTERVAL=${r.interval}`;
      if (r.byWeekday?.length) rule += `;BYDAY=${r.byWeekday.map((d) => DAYCODE[d]).join(",")}`;
      if (r.until) rule += `;UNTIL=${dateStamp(r.until)}`;
      else if (r.count) rule += `;COUNT=${r.count}`;
      lines.push(`RRULE:${rule}`);
      if (e.exdates?.length) lines.push(e.allDay ? `EXDATE;VALUE=DATE:${e.exdates.map(dateStamp).join(",")}` : `EXDATE:${e.exdates.map((d) => utcStamp(new Date(`${d}T00:00`).getTime() + (e.start - new Date(new Date(e.start).toDateString()).getTime()))).join(",")}`);
    }
    if (e.seriesId && e.originalDate) lines.push(`X-BASE-ORIGINAL-DATE:${e.originalDate}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
