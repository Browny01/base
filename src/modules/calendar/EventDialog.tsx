import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { CircleCheck, Trash2 } from "lucide-react";
import { Button, Dialog, Switch } from "@/design/ui";
import { createEvent, getRecord, patchRecord, softDelete } from "@/data/store";
import { atTime, localDateOf, minutesOfDay } from "@/domain/calendar";
import { addDays } from "@/domain/dates";
import type { CalendarEvent, Recurrence } from "@/domain/types";
import { toast } from "@/state/toasts";
import { setSelection, useUi } from "@/state/ui";
import { RepeatPicker } from "./RepeatPicker";

interface Draft {
  id?: string;
  title: string;
  notes: string;
  allDay: boolean;
  date: string;
  endDate: string;
  startMin: number;
  endMin: number;
  recurrence: Recurrence | null;
  taskId: string | null;
}

export const useEventDialog = create<{ draft: Draft | null }>(() => ({ draft: null }));

export function openNewEvent(date: string, startMin = 9 * 60, endMin = startMin + 60, allDay = false) {
  useEventDialog.setState({ draft: { title: "", notes: "", allDay, date, endDate: date, startMin, endMin: Math.min(endMin, 24 * 60), recurrence: null, taskId: null } });
}

export function openEditEvent(ev: CalendarEvent) {
  const date = ev.allDay ? (ev.date ?? localDateOf(ev.start)) : localDateOf(ev.start);
  useEventDialog.setState({
    draft: {
      id: ev.id, title: ev.title, notes: ev.notes, allDay: ev.allDay, date, endDate: ev.allDay ? (ev.endDate ?? date) : localDateOf(ev.end - 1),
      startMin: minutesOfDay(ev.start), endMin: ev.allDay ? 24 * 60 : minutesOfDay(ev.end) || 24 * 60, recurrence: ev.recurrence, taskId: ev.taskId,
    },
  });
}

const toTime = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function EventDialog() {
  const draft = useEventDialog((s) => s.draft);
  const [d, setD] = useState<Draft | null>(draft);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => setD(draft), [draft]);
  const close = () => useEventDialog.setState({ draft: null });
  if (!d) return <Dialog open={false} onOpenChange={() => {}} title="Event"><span /></Dialog>;
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });

  const save = () => {
    const title = d.title.trim() || "Untitled event";
    const endDate = d.endDate < d.date ? d.date : d.endDate;
    const fields = d.allDay
      ? { allDay: true, date: d.date, endDate, start: atTime(d.date, 0), end: atTime(addDays(endDate, 1), 0) }
      : (() => {
          // Timed events are single-day; an end at or before the start means it runs past midnight.
          const start = atTime(d.date, d.startMin);
          const end = d.endMin <= d.startMin ? atTime(addDays(d.date, 1), d.endMin) : atTime(d.date, d.endMin);
          return { allDay: false, date: null, endDate: null, start, end: Math.max(start + 15 * 60_000, end) };
        })();
    if (d.id) patchRecord("events", d.id, { title, notes: d.notes, recurrence: d.recurrence, ...fields }, "Edit event");
    else createEvent({ title, notes: d.notes, recurrence: d.recurrence, taskId: d.taskId, ...fields });
    close();
  };

  const task = d.taskId ? getRecord("tasks", d.taskId) : undefined;
  return (
    <Dialog
      open={!!draft}
      onOpenChange={(o) => !o && close()}
      title={d.id ? (task ? "Time block" : "Edit event") : "New event"}
      initialFocus={() => titleRef.current}
      className="event-dialog"
      footer={
        <>
          {d.id && (
            <Button
              variant="ghost"
              style={{ marginRight: "auto", color: "var(--danger)" }}
              onClick={() => {
                const id = d.id!;
                softDelete("events", [id], "Delete event");
                close();
                toast({ title: "Event deleted", action: { label: "Undo", run: () => patchRecord("events", id, { deletedAt: null }, "Restore event") } });
              }}
            >
              <Trash2 strokeWidth={1.75} /> Delete
            </Button>
          )}
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={save}>{d.id ? "Save" : "Create event"}</Button>
        </>
      }
    >
      <div className="dialog-body event-form">
        <input
          ref={titleRef}
          className="event-title"
          placeholder="Event title"
          value={d.title}
          aria-label="Event title"
          onChange={(e) => set({ title: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
        {task && (
          <button className="chip event-task" onClick={() => { close(); setSelection({ kind: "task", id: task.id }); useUi.setState({ inspectorOpen: true }); }}>
            <CircleCheck strokeWidth={1.75} /> {task.title}
          </button>
        )}
        <div className="event-row">
          <span className="faint">All day</span>
          <Switch checked={d.allDay} label="All day" onChange={(v) => set({ allDay: v })} />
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
          <RepeatPicker value={d.recurrence} anchor={d.date} onChange={(recurrence) => set({ recurrence })} allowCompletion={false} />
        </div>
        <textarea className="input event-notes" placeholder="Notes" rows={3} value={d.notes} aria-label="Notes" onChange={(e) => set({ notes: e.target.value })} />
        {d.recurrence && d.id && <p className="faint" style={{ fontSize: "var(--text-xs)" }}>Changes apply to every occurrence.</p>}
      </div>
    </Dialog>
  );
}
