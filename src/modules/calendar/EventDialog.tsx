import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { CircleCheck, Lock, Trash2 } from "lucide-react";
import { Button, Dialog, Switch } from "@/design/ui";
import { useData, createEvent, deleteOccurrence, editOccurrence, getRecord, patchRecord, type OccurrenceScope } from "@/data/store";
import { atTime, localDateOf, minutesOfDay } from "@/domain/calendar";
import { addDays } from "@/domain/dates";
import type { CalendarEvent, Recurrence } from "@/domain/types";
import { toast } from "@/state/toasts";
import { setSelection, useUi } from "@/state/ui";
import { RepeatPicker } from "./RepeatPicker";

interface Draft {
  id?: string;
  calendarId?: string | null;
  title: string;
  notes: string;
  allDay: boolean;
  date: string;
  endDate: string;
  startMin: number;
  endMin: number;
  recurrence: Recurrence | null;
  taskId: string | null;
  /** The occurrence being edited, for recurring events. */
  occurrence?: { date: string; start: number };
  readOnly?: string;
}

export const useEventDialog = create<{ draft: Draft | null }>(() => ({ draft: null }));

/** "This event / This and following / All events" prompt for recurring series. */
export const useScopePrompt = create<{ pending: { title: string; run: (s: OccurrenceScope) => void } | null }>(() => ({ pending: null }));
export function askScope(title: string, run: (s: OccurrenceScope) => void) {
  useScopePrompt.setState({ pending: { title, run } });
}

export function openNewEvent(date: string, startMin = 9 * 60, endMin = startMin + 60, allDay = false) {
  useEventDialog.setState({ draft: { title: "", notes: "", allDay, date, endDate: date, startMin, endMin: Math.min(endMin, 24 * 60), recurrence: null, taskId: null } });
}

export function openEditEvent(ev: CalendarEvent, occurrence?: { date: string; start: number }) {
  const date = occurrence?.date ?? (ev.allDay ? (ev.date ?? localDateOf(ev.start)) : localDateOf(ev.start));
  const span = ev.allDay && ev.date && ev.endDate ? Math.round((new Date(ev.endDate).getTime() - new Date(ev.date).getTime()) / 86_400_000) : 0;
  const cal = ev.calendarId ? getRecord("calendars", ev.calendarId) : undefined;
  useEventDialog.setState({
    draft: {
      id: ev.id, title: ev.title, notes: ev.notes, allDay: ev.allDay, date, endDate: ev.allDay ? addDays(date, span) : localDateOf((occurrence?.start ?? ev.start) + (ev.end - ev.start) - 1),
      startMin: minutesOfDay(ev.start), endMin: ev.allDay ? 24 * 60 : minutesOfDay(ev.end) || 24 * 60, recurrence: ev.recurrence, taskId: ev.taskId,
      occurrence: ev.recurrence && occurrence ? occurrence : undefined,
      calendarId: ev.calendarId,
      readOnly: cal && (!cal.provider || ev.remote?.readOnly) ? cal.name : undefined,
    },
  });
}

const toTime = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function EventDialog() {
  const calendars = useData((s) => s.tables.calendars);
  useData((s) => s.versions.calendars);
  const draft = useEventDialog((s) => s.draft);
  const [d, setD] = useState<Draft | null>(draft);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => setD(draft), [draft]);
  const close = () => useEventDialog.setState({ draft: null });
  if (!d) return <ScopePrompt />;
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const ro = !!d.readOnly;

  const fields = () => {
    const endDate = d.endDate < d.date ? d.date : d.endDate;
    if (d.allDay) return { allDay: true, date: d.date, endDate, start: atTime(d.date, 0), end: atTime(addDays(endDate, 1), 0) };
    // Timed events are single-day; an end at or before the start means it runs past midnight.
    const start = atTime(d.date, d.startMin);
    const end = d.endMin <= d.startMin ? atTime(addDays(d.date, 1), d.endMin) : atTime(d.date, d.endMin);
    return { allDay: false, date: null, endDate: null, start, end: Math.max(start + 15 * 60_000, end) };
  };

  const save = () => {
    const title = d.title.trim() || "Untitled event";
    const f = fields();
    if (!d.id) {
      createEvent({ title, notes: d.notes, recurrence: d.recurrence, taskId: d.taskId, calendarId: d.calendarId, ...f });
      return close();
    }
    const ev = getRecord("events", d.id);
    if (!ev) return close();
    if (ev.recurrence && d.occurrence) {
      const occ = d.occurrence;
      close();
      askScope("Edit recurring event", (scope) => {
        if (scope === "all") {
          // Keep the series anchored on its first date; shift by the change made to this occurrence.
          const shift = f.start - occ.start;
          patchRecord("events", ev.id, { title, notes: d.notes, recurrence: d.recurrence, allDay: f.allDay, start: ev.start + shift, end: ev.start + shift + (f.end - f.start), date: f.allDay ? ev.date : null, endDate: f.allDay ? ev.endDate : null }, "Edit event");
        } else {
          editOccurrence(ev, occ.date, { title, notes: d.notes, ...f, ...(scope === "following" ? { recurrence: d.recurrence ? { ...d.recurrence, until: d.recurrence.until ?? null } : null } : {}) }, scope, occ.start);
        }
      });
      return;
    }
    patchRecord("events", d.id, { title, notes: d.notes, recurrence: d.recurrence, ...f }, "Edit event");
    close();
  };

  const remove = () => {
    const ev = getRecord("events", d.id!);
    if (!ev) return close();
    close();
    const undoable = () => toast({ title: "Event deleted", action: { label: "Undo", run: () => patchRecord("events", ev.id, { deletedAt: null }, "Restore event") } });
    if (ev.recurrence && d.occurrence) {
      const occ = d.occurrence;
      askScope("Delete recurring event", (scope) => {
        deleteOccurrence(ev, occ.date, scope);
        if (scope === "all") undoable();
        else toast({ title: scope === "this" ? "Occurrence deleted" : "Following occurrences deleted" });
      });
    } else {
      deleteOccurrence(ev, d.date, "all");
      undoable();
    }
  };

  const task = d.taskId ? getRecord("tasks", d.taskId) : undefined;
  return (
    <>
      <Dialog
        open={!!draft}
        onOpenChange={(o) => !o && close()}
        title={ro ? "Event" : d.id ? (task ? "Time block" : "Edit event") : "New event"}
        initialFocus={() => (ro ? null : titleRef.current)}
        className="event-dialog"
        footer={
          ro ? (
            <Button onClick={close}>Close</Button>
          ) : (
            <>
              {d.id && (
                <Button variant="ghost" style={{ marginRight: "auto", color: "var(--danger)" }} onClick={remove}>
                  <Trash2 strokeWidth={1.75} /> Delete
                </Button>
              )}
              <Button onClick={close}>Cancel</Button>
              <Button variant="primary" onClick={save}>{d.id ? "Save" : "Create event"}</Button>
            </>
          )
        }
      >
        <div className="dialog-body event-form">
          {!d.id && [...calendars.values()].some((calendar) => calendar.provider && !calendar.deletedAt) && (
            <label className="event-field">
              Calendar
              <select className="input" value={d.calendarId ?? ""} onChange={(e) => set({ calendarId: e.target.value || null, recurrence: e.target.value ? null : d.recurrence })}>
                <option value="">Base</option>
                {[...calendars.values()].filter((calendar) => calendar.provider && !calendar.deletedAt)
                  .map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}
              </select>
            </label>
          )}
          {ro && <div className="chip event-readonly"><Lock strokeWidth={1.75} /> From “{d.readOnly}” · read-only subscription</div>}
          <input ref={titleRef} className="event-title" placeholder="Event title" value={d.title} aria-label="Event title" readOnly={ro}
            onChange={(e) => set({ title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && !ro && save()} />
          {task && (
            <button className="chip event-task" onClick={() => { close(); setSelection({ kind: "task", id: task.id }); useUi.setState({ inspectorOpen: true }); }}>
              <CircleCheck strokeWidth={1.75} /> {task.title}
            </button>
          )}
          <fieldset disabled={ro} className="event-fields">
            <div className="event-row">
              <span className="faint">All day</span>
              <Switch checked={d.allDay} label="All day" onChange={(v) => !ro && set({ allDay: v })} />
            </div>
            <div className="event-row">
              <span className="faint">{d.allDay ? "From" : "Date"}</span>
              <input type="date" className="input" value={d.date} aria-label="Date" onChange={(e) => e.target.value && set({ date: e.target.value, endDate: e.target.value > d.endDate ? e.target.value : d.endDate })} />
              {d.allDay ? (
                <>
                  <span className="faint">to</span>
                  <input type="date" className="input" value={d.endDate} aria-label="End date" onChange={(e) => e.target.value && set({ endDate: e.target.value })} />
                </>
              ) : (
                <>
                  <input type="time" className="input" step={300} value={toTime(d.startMin)} aria-label="Start time" onChange={(e) => {
                    const s = fromTime(e.target.value);
                    set({ startMin: s, endMin: s + (d.endMin - d.startMin) });
                  }} />
                  <span className="faint">–</span>
                  <input type="time" className="input" step={300} value={toTime(d.endMin)} aria-label="End time" onChange={(e) => set({ endMin: fromTime(e.target.value) })} />
                </>
              )}
            </div>
            <div className="event-row">
              <span className="faint">Repeat</span>
              {ro || d.calendarId ? <span>{d.recurrence ? "Repeats" : "Doesn't repeat"}</span> : <RepeatPicker value={d.recurrence} anchor={d.date} onChange={(recurrence) => set({ recurrence })} allowCompletion={false} />}
            </div>
            <textarea className="input event-notes" placeholder="Notes" rows={3} value={d.notes} aria-label="Notes" readOnly={ro} onChange={(e) => set({ notes: e.target.value })} />
          </fieldset>
        </div>
      </Dialog>
      <ScopePrompt />
    </>
  );
}

export function ScopePrompt() {
  const pending = useScopePrompt((s) => s.pending);
  const choose = (s: OccurrenceScope) => {
    const p = useScopePrompt.getState().pending;
    useScopePrompt.setState({ pending: null });
    p?.run(s);
  };
  return (
    <Dialog open={!!pending} onOpenChange={(o) => !o && useScopePrompt.setState({ pending: null })} title={pending?.title ?? ""} className="scope-dialog">
      <div className="dialog-body scope-options">
        <Button variant="secondary" onClick={() => choose("this")}>This event</Button>
        <Button variant="secondary" onClick={() => choose("following")}>This and following events</Button>
        <Button variant="secondary" onClick={() => choose("all")}>All events</Button>
      </div>
    </Dialog>
  );
}
