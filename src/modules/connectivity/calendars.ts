import { invoke } from "@tauri-apps/api/core";
import { addSubscription, commit, getRecord, patchRecord, useData, type Change } from "@/data/store";
import { parseIcs, parseRrule, exportIcs } from "@/domain/ics";
import { addDays, parseLocalDate, toLocalDate } from "@/domain/dates";
import { newId } from "@/domain/ids";
import type { CalendarEvent, ExternalCalendar } from "@/domain/types";

type Provider = "google" | "caldav";
type Wire = { key: string; revision: string; event: Fields; readOnly: boolean; raw?: string; uid?: string };
type Fields = Pick<CalendarEvent, "title" | "notes" | "allDay" | "start" | "end" | "date" | "endDate" | "tz" | "recurrence" | "exdates">;
type Response = { body: string; etag: string | null };
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export async function addConnectedCalendar(name: string, provider: Provider, profile: Record<string, string>) {
  const workspace = useData.getState().activeWorkspaceId;
  const id = newId();
  await invoke("connectivity_save", { id, profile: { ...profile, provider } });
  if (useData.getState().activeWorkspaceId !== workspace) {
    await invoke("connectivity_forget", { id });
    throw new Error("The workspace changed while connecting.");
  }
  return addSubscription("", name, { id, provider, url: null });
}

export async function setCalendarCredentials(calendar: ExternalCalendar, profile: Record<string, string>) {
  await invoke("connectivity_save", { id: calendar.id, profile: { ...profile, provider: calendar.provider } });
}

const action = (id: string, args: Record<string, unknown>) => invoke<Response>("connectivity_calendar", { id, action: args });
const values = (event: Fields) => [event.title, event.notes, event.allDay, event.allDay ? event.date : event.start, event.allDay ? event.endDate : event.end, event.recurrence, event.exdates ?? []];
const fingerprint = (event: Fields) => JSON.stringify(values(event));
const googleId = (eventId: string) => "ba5e" + [...eventId].map((char) => char.charCodeAt(0).toString(16)).join("");

function recordsFromGoogle(records: Array<Record<string, unknown>>): Wire[] {
  const rows: Wire[] = [];
  const overrides = new Map<string, Set<string>>();
  for (const record of records) {
    if (typeof record.recurringEventId !== "string") continue;
    const start = record.originalStartTime as { date?: string; dateTime?: string } | undefined;
    const value = start?.dateTime ? Date.parse(start.dateTime) : NaN;
    const original = start?.date ?? (Number.isFinite(value) ? toLocalDate(new Date(value)) : null);
    if (!original) continue;
    const set = overrides.get(record.recurringEventId) ?? new Set<string>();
    set.add(original);
    overrides.set(record.recurringEventId, set);
  }
  for (const record of records) {
    const { id, etag, start, end, summary, description, status } = record;
    if (status === "cancelled" || typeof id !== "string" || typeof etag !== "string" || !start || !end) continue;
    const first = start as { date?: string; dateTime?: string; timeZone?: string };
    const last = end as typeof first;
    const allDay = Boolean(first.date && last.date);
    const begin = allDay ? parseLocalDate(first.date!).getTime() : Date.parse(first.dateTime ?? "");
    const finish = allDay ? parseLocalDate(last.date!).getTime() : Date.parse(last.dateTime ?? "");
    if (!Number.isFinite(begin) || !Number.isFinite(finish) || finish <= begin) continue;
    const lines = Array.isArray(record.recurrence) ? record.recurrence.filter((line): line is string => typeof line === "string") : [];
    const rule = lines.find((line) => line.startsWith("RRULE:"));
    const tz = first.timeZone ?? zone();
    const exceptions = [...(overrides.get(id) ?? [])];
    for (const line of lines.filter((item) => /^EXDATE(?:[:;])/.test(item))) {
      const parsed = parseIcs(`BEGIN:VEVENT\r\nDTSTART:20260101T000000Z\r\n${line.replace(/[\r\n]/g, "")}\r\nEND:VEVENT`, tz);
      exceptions.push(...(parsed.events[0]?.exdates ?? []));
    }
    rows.push({ key: id, revision: etag, readOnly: Boolean(record.recurringEventId || lines.length || Array.isArray(record.attendees) && record.attendees.length || record.locked || record.eventType && record.eventType !== "default" || (record.organizer as { self?: boolean } | undefined)?.self === false),
      event: { title: typeof summary === "string" ? summary : "Untitled event", notes: typeof description === "string" ? description : "",
        start: begin, end: finish, allDay, date: allDay ? first.date! : null, endDate: allDay ? addDays(last.date!, -1) : null, tz, recurrence: rule ? parseRrule(rule.slice(6), [], tz) : null, exdates: [...new Set(exceptions)] } });
  }
  return rows;
}

function recordsFromDav(xml: string): Wire[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.documentElement.localName !== "multistatus" || doc.documentElement.namespaceURI !== "DAV:" || doc.querySelector("parsererror")) throw new Error("CalDAV returned an invalid response.");
  const raw = [...doc.getElementsByTagNameNS("DAV:", "response")];
  return raw.flatMap((item) => {
    const key = item.getElementsByTagNameNS("DAV:", "href")[0]?.textContent;
    const revision = item.getElementsByTagNameNS("DAV:", "getetag")[0]?.textContent;
    const text = item.getElementsByTagNameNS("urn:ietf:params:xml:ns:caldav", "calendar-data")[0]?.textContent;
    if (!key) throw new Error("CalDAV response is missing an event path.");
    if (!revision || !text) throw new Error("CalDAV did not return an event revision and data. Check calendar permissions.");
    const events = parseIcs(text).events;
    if (!events.length) throw new Error("CalDAV returned an event Base could not parse.");
    return events.map((event, i) => ({
      key: events.length > 1 ? key + "#" + i : key, revision, raw: text, uid: event.uid,
      readOnly: events.length > 1 || /^(?:RRULE|RDATE|RECURRENCE-ID|ATTENDEE|ORGANIZER|STATUS:CANCELLED)(?:[:;]|$)/im.test(text),
      event: { title: event.title, notes: event.notes, start: event.start, end: event.end,
        allDay: event.allDay, date: event.date, endDate: event.endDate, tz: event.tz, recurrence: event.recurrence, exdates: [...event.exdates] },
    }));
  });
}

async function remoteEvents(id: string, provider: Provider, request: typeof action) {
  if (provider === "caldav") return recordsFromDav((await request(id, { kind: "list" })).body);
  let page: string | undefined;
  const records: Array<Record<string, unknown>> = [];
  for (let index = 0; index < 40; index++) {
    const response = await request(id, { kind: "list", page });
    const result = JSON.parse(response.body) as { items?: Array<Record<string, unknown>>; nextPageToken?: string };
    if (!Array.isArray(result.items)) throw new Error("Google returned an invalid calendar response.");
    records.push(...result.items);
    page = result.nextPageToken;
    if (!page) return recordsFromGoogle(records);
  }
  throw new Error("This calendar exceeds the sync limit of 10,000 events.");
}

export async function readConnectedCalendar(id: string) {
  const calendar = getRecord("calendars", id);
  if (!calendar?.provider || calendar.deletedAt || useData.getState().activeWorkspaceId !== calendar.workspaceId) {
    throw new Error("Calendar connection not found.");
  }
  const events = await remoteEvents(id, calendar.provider, action);
  const active = getRecord("calendars", id);
  if (useData.getState().activeWorkspaceId !== calendar.workspaceId || !active || active.deletedAt) {
    throw new Error("Calendar connection changed while reading.");
  }
  return events.map(({ key, event }) => ({ key, event }));
}

function payload(event: CalendarEvent, source?: Wire) {
  const iso = (milliseconds: number) => new Date(milliseconds).toISOString();
  const timed = (value: number) => ({ dateTime: iso(value) });
  const fields = {
    id: googleId(event.id),
    summary: event.title,
    description: event.notes,
    start: event.allDay ? { date: event.date } : timed(event.start),
    end: event.allDay ? { date: addDays(event.endDate ?? event.date!, 1) } : timed(event.end),
  };
  const ics = exportIcs([{ ...event, externalUid: source?.uid ?? null }]);
  const { id: _id, ...patch } = fields;
  if (!source?.raw) return { event: source ? patch : fields, ics };
  // Preserve provider metadata and alarms when editing an ordinary single event.
  const edited = ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).filter((line) => /^(?:DTSTART|DTEND|SUMMARY|DESCRIPTION)(?:[:;])/.test(line));
  const lines = source.raw.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  let depth = 0;
  const preserved = lines.flatMap((line) => {
    if (line === "BEGIN:VEVENT") { depth = 1; return [line, ...edited]; }
    if (depth && line.startsWith("BEGIN:")) depth++;
    if (depth && line.startsWith("END:")) depth--;
    if (depth === 1 && /^(?:DTSTART|DTEND|DURATION|SUMMARY|DESCRIPTION)(?:[:;])/.test(line)) return [];
    return [line];
  });
  return { event: patch, ics: preserved.join("\r\n") };
}

const running = new Set<string>();

export async function syncConnectedCalendar(id: string, pushDeletes = false, preferProvider = false, request = action) {
  const calendar = getRecord("calendars", id);
  if (!calendar?.provider) throw new Error("Calendar connection not found.");
  if (running.has(id)) throw new Error("Calendar is already syncing.");
  running.add(id);
  try {
    const found = new Map((await remoteEvents(id, calendar.provider, request)).map((wire) => [wire.key, wire]));
    const active = () => useData.getState().activeWorkspaceId === calendar.workspaceId && Boolean(getRecord("calendars", id));
    if (!active()) throw new Error("Workspace changed while syncing.");
    const local = [...useData.getState().tables.events.values()].filter((event) => event.calendarId === id);
    const changes: Change[] = [];
    const warnings: string[] = [];
    const stamp = Date.now();
    const patch = (before: CalendarEvent | null, wire: Wire) => {
      const base: CalendarEvent = before ?? { id: newId(), calendarId: id, workspaceId: calendar.workspaceId, taskId: null, color: null, createdAt: stamp, updatedAt: stamp, deletedAt: null, ...wire.event };
      changes.push({ table: "events", before, after: { ...base, ...wire.event, deletedAt: null, updatedAt: stamp,
        remote: { key: wire.key, revision: wire.revision, fingerprint: fingerprint(wire.event), readOnly: wire.readOnly } } });
    };
    for (const here of local) {
      if (!active()) throw new Error("Workspace changed while syncing.");
      const link = here.remote;
      const deterministic = calendar.provider === "google" ? googleId(here.id) : here.id + ".ics";
      const there = link ? found.get(link.key) : found.get(deterministic) ?? [...found.values()].find((item) => item.uid === here.id + "@base.local");
      if (there) found.delete(there.key);
      if (!link) {
        if (here.deletedAt) continue;
        if (there) { patch(here, there); continue; }
        if (preferProvider) continue;
        if (here.recurrence) { warnings.push(`${here.title}: recurring events are not published.`); continue; }
        await request(id, { kind: "create", key: deterministic, ...payload(here) });
        // The deterministic provider ID makes recovery safe if reload follows this write.
        continue;
      }
      const changed = Boolean(here.deletedAt || link.fingerprint !== fingerprint(here));
      if (!there) {
        if (here.deletedAt) continue;
        if (changed && !preferProvider) warnings.push(`${here.title}: removed at the provider while edited in Base.`);
        else changes.push({ table: "events", before: here, after: { ...here, deletedAt: stamp, updatedAt: stamp } });
        continue;
      }
      if (!changed) {
        if (there.revision !== link.revision) patch(here, there);
        continue;
      }
      if (!here.deletedAt && fingerprint(here) === fingerprint(there.event)) {
        patch(here, there);
        continue;
      }
      if (there.revision !== link.revision || link.readOnly || there.readOnly) {
        if (preferProvider) patch(here, there);
        else warnings.push(`${here.title}: provider version changed or this is a read-only event.`);
        continue;
      }
      if (preferProvider) continue;
      if (here.deletedAt) {
        if (pushDeletes) await request(id, { kind: "delete", key: link.key, revision: link.revision });
        else warnings.push(`${here.title}: allow provider deletions to remove this event remotely.`);
      } else if (!here.recurrence) {
        const updated = await request(id, { kind: "update", key: link.key, revision: link.revision, ...payload(here, there) });
        let etag = updated.etag;
        if (calendar.provider === "google" && updated.body) etag = JSON.parse(updated.body).etag ?? etag;
        if (etag) {
          const latest = getRecord("events", here.id);
          if (latest && active()) {
            patchRecord("events", here.id, { remote: { ...link, revision: etag, fingerprint: fingerprint(here) } }, "Update connection", { undoable: false });
          }
        }
      } else warnings.push(`${here.title}: recurring edits are not published.`);
    }
    if (!active()) throw new Error("Workspace changed while syncing.");
    for (const remote of found.values()) patch(null, remote);
    // Never overwrite local edits made while the network requests were in flight.
    commit("Sync calendar", changes.filter(({ before }) => !before || getRecord("events", before.id) === before), { undoable: false });
    patchRecord("calendars", id, { lastSyncedAt: Date.now(), lastError: null }, "Sync calendar", { undoable: false });
    return warnings;
  } finally { running.delete(id); }
}

