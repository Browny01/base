import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button, IconButton, Segmented } from "@/design/ui";
import { getRecord, setRecordValue } from "@/data/store";
import { addDays, parseLocalDate, toLocalDate, today } from "@/domain/dates";
import { startOfWeek } from "@/domain/calendar";
import { rowColor, titleProp, type DateRange } from "@/domain/database";
import type { Collection, DbRecord, Id, PropertyDef, ViewDef } from "@/domain/types";
import { ContextMenu } from "@/design/ui";
import { CellValue, openRecord } from "./cells";
import { recordMenu } from "./CardViews";
import { addRecordIn, type DbViewProps } from "./TableView";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Start and end day (inclusive) of a record on a view's date properties. */
export function spanOf(r: DbRecord, start: PropertyDef | undefined, end: PropertyDef | undefined): { from: string; to: string } | null {
  if (!start) return null;
  const v = start.type === "createdTime" ? r.createdAt : start.type === "modifiedTime" ? r.updatedAt : r.values[start.id];
  let from: string | null = null;
  let to: string | null = null;
  if (typeof v === "number") from = toLocalDate(new Date(v));
  else if (start.type === "dateRange") {
    const dr = v as DateRange | null;
    from = dr?.start?.slice(0, 10) ?? null;
    to = dr?.end?.slice(0, 10) ?? null;
  } else if (typeof v === "string") from = v.slice(0, 10);
  if (end && start.type !== "dateRange") {
    const e = r.values[end.id];
    if (typeof e === "string") to = e.slice(0, 10);
  }
  if (!from) return null;
  if (!to || to < from) to = from;
  return { from, to };
}

const daysBetween = (a: string, b: string) => Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86_400_000);

/** Moves a record's dates by whole days (keeps any time of day). */
function shiftDates(r: DbRecord, start: PropertyDef, end: PropertyDef | undefined, dFrom: number, dTo: number) {
  const shift = (s: unknown, d: number) => (typeof s === "string" && s ? addDays(s.slice(0, 10), d) + s.slice(10) : s);
  if (start.type === "dateRange") {
    const dr = r.values[start.id] as DateRange | null;
    if (!dr) return;
    const next = { start: shift(dr.start, dFrom) as string, end: shift(dr.end ?? dr.start, dTo) as string };
    if (next.end < next.start) next.end = next.start;
    setRecordValue(r.id, start.id, next, "Reschedule");
  } else if (start.type === "date") {
    if (dFrom) setRecordValue(r.id, start.id, shift(r.values[start.id], dFrom), "Reschedule");
    if (end && dTo) {
      const cur = r.values[end.id] ?? r.values[start.id];
      setRecordValue(r.id, end.id, shift(cur, dTo), "Reschedule");
    }
  }
}

function useDateProps(c: Collection, view: ViewDef) {
  const start = view.datePropId ? c.properties.find((p) => p.id === view.datePropId) : undefined;
  const end = view.endPropId ? c.properties.find((p) => p.id === view.endPropId) : undefined;
  return { start, end, editable: start?.type === "date" || start?.type === "dateRange" };
}

// ---- Calendar ----------------------------------------------------------------------------

export function CalendarDbView({ c, view, rows, res }: DbViewProps) {
  const { start, end, editable } = useDateProps(c, view);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [expanded, setExpanded] = useState<string | null>(null);
  const drag = useRef<{ id: Id; day: string } | null>(null);
  const first = `${month}-01`;
  const gridStart = startOfWeek(first);
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);
  const last = days[41]!;
  const { byDay, undated } = useMemo(() => {
    const map = new Map<string, DbRecord[]>();
    let none = 0;
    for (const r of rows) {
      const s = spanOf(r, start, end);
      if (!s) {
        none++;
        continue;
      }
      if (s.to < gridStart || s.from > last) continue;
      const a = s.from < gridStart ? gridStart : s.from;
      const b = s.to > last ? last : s.to;
      for (let d = a; d <= b; d = addDays(d, 1)) (map.get(d) ?? map.set(d, []).get(d)!).push(r);
    }
    return { byDay: map, undated: none };
  }, [rows, start, end, gridStart, last]);
  if (!start) return <div className="db-view-empty faint">Choose a date property in Layout to place records on the calendar.</div>;
  const [y, m] = month.split("-").map(Number);
  const go = (d: number) => {
    const dt = new Date(y!, m! - 1 + d, 1);
    setMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`);
  };
  const t = today();
  return (
    <div className="db-cal">
      <div className="db-cal-head">
        <strong>{MONTHS[m! - 1]} {y}</strong>
        <IconButton icon={ChevronLeft} label="Previous month" size="sm" onClick={() => go(-1)} />
        <Button size="sm" variant="ghost" onClick={() => setMonth(t.slice(0, 7))}>Today</Button>
        <IconButton icon={ChevronRight} label="Next month" size="sm" onClick={() => go(1)} />
        {undated > 0 && <span className="faint db-cal-undated">{undated.toLocaleString()} without {start.name.toLowerCase()}</span>}
      </div>
      <div className="db-cal-grid" role="grid" aria-label={`${MONTHS[m! - 1]} ${y}`}>
        {DOW.map((d) => <div key={d} className="db-cal-dow" role="columnheader">{d}</div>)}
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          const open = expanded === d;
          const shown = open ? list : list.slice(0, 3);
          return (
            <div
              key={d}
              role="gridcell"
              className="db-cal-day"
              data-out={d.slice(0, 7) !== month || undefined}
              data-today={d === t || undefined}
              onDragOver={(e) => editable && e.preventDefault()}
              onDrop={() => {
                const dg = drag.current;
                drag.current = null;
                const r = dg && getRecord("dbRecords", dg.id);
                if (!dg || !r || !start || dg.day === d) return;
                const delta = daysBetween(dg.day, d);
                shiftDates(r, start, end, delta, delta);
              }}
            >
              <span className="db-cal-num">
                {d.slice(8) === "01" ? `${MONTHS[Number(d.slice(5, 7)) - 1]!.slice(0, 3)} 1` : Number(d.slice(8))}
                {editable && <button className="db-cal-add" aria-label={`Add on ${d}`} onClick={() => openRecord(addRecordIn(c, view, undefined, start.type === "dateRange" ? { [start.id]: { start: d, end: d } } : { [start.id]: d }).id)}><Plus size={12} /></button>}
              </span>
              {shown.map((r) => {
                const color = view.formats.length ? rowColor(view, c, res, r) : undefined;
                return (
                  <ContextMenu key={r.id} items={recordMenu(r)}>
                    <button
                      className="db-cal-chip"
                      draggable={editable}
                      data-color={color ? true : undefined}
                      style={color ? ({ "--row-tint": color } as React.CSSProperties) : { "--row-tint": c.color } as React.CSSProperties}
                      onDragStart={() => (drag.current = { id: r.id, day: d })}
                      onClick={() => openRecord(r.id)}
                    >
                      <CellValue p={titleProp(c)} r={r} res={res} />
                    </button>
                  </ContextMenu>
                );
              })}
              {list.length > 3 && <button className="db-cal-more" onClick={() => setExpanded(open ? null : d)}>{open ? "Show less" : `+${list.length - 3} more`}</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---- Timeline ----------------------------------------------------------------------------

const ZOOM = { week: 36, month: 14, quarter: 5 } as const;
type Zoom = keyof typeof ZOOM;
const ROW = 34;
const LABEL_W = 220;

export function TimelineView({ c, view, rows, res, embedded }: DbViewProps) {
  const { start, end, editable } = useDateProps(c, view);
  const [zoom, setZoom] = useState<Zoom>("month");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<{ id: Id; dFrom: number; dTo: number } | null>(null);
  const dated = useMemo(() => rows.map((r) => ({ r, s: spanOf(r, start, end) })).filter((x): x is { r: DbRecord; s: { from: string; to: string } } => !!x.s), [rows, start, end]);
  const t = today();
  const range = useMemo(() => {
    let a = addDays(t, -30);
    let b = addDays(t, 90);
    for (const { s } of dated) {
      if (s.from < a) a = s.from;
      if (s.to > b) b = s.to;
    }
    return { from: startOfWeek(addDays(a, -7)), to: addDays(b, 21) };
  }, [dated, t]);
  const dayW = ZOOM[zoom];
  const total = daysBetween(range.from, range.to) + 1;
  const width = total * dayW;
  const v = useVirtualizer({ count: dated.length, getScrollElement: () => scrollRef.current, estimateSize: () => ROW, overscan: 8, scrollMargin: 44 });
  const months = useMemo(() => {
    const out: Array<{ label: string; x: number; w: number }> = [];
    let d = range.from;
    while (d <= range.to) {
      const dt = parseLocalDate(d);
      const next = toLocalDate(new Date(dt.getFullYear(), dt.getMonth() + 1, 1));
      const endD = next > range.to ? addDays(range.to, 1) : next;
      out.push({ label: `${MONTHS[dt.getMonth()]!.slice(0, 3)} ${dt.getFullYear()}`, x: daysBetween(range.from, d) * dayW, w: daysBetween(d, endD) * dayW });
      d = next;
    }
    return out;
  }, [range, dayW]);
  if (!start) return <div className="db-view-empty faint">Choose a start date in Layout to draw the timeline.</div>;

  const beginDrag = (e: React.PointerEvent, r: DbRecord, mode: "move" | "end") => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    let moved = false;
    let st = { dFrom: 0, dTo: 0 };
    const onMove = (ev: PointerEvent) => {
      const d = Math.round((ev.clientX - x0) / dayW);
      if (Math.abs(ev.clientX - x0) > 3) moved = true;
      st = mode === "move" ? { dFrom: d, dTo: d } : { dFrom: 0, dTo: d };
      setDragState({ id: r.id, ...st });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragState(null);
      if (!moved) return openRecord(r.id);
      if (st.dFrom || st.dTo) shiftDates(r, start, end ?? (start.type === "date" && mode === "end" ? start : undefined), st.dFrom, st.dTo);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const todayX = daysBetween(range.from, t) * dayW;
  // Open on whichever comes first: today or the earliest record near it.
  const firstNear = dated.reduce<string | null>((m, { s }) => (s.to >= addDays(t, -60) && (!m || s.from < m) ? s.from : m), null);
  const startX = Math.max(0, daysBetween(range.from, firstNear && firstNear < t ? firstNear : t) * dayW - 7 * dayW);
  return (
    <div className="db-timeline">
      <div className="db-cal-head">
        <Segmented label="Zoom" value={zoom} onChange={setZoom} options={[{ value: "week", label: "Weeks" }, { value: "month", label: "Months" }, { value: "quarter", label: "Quarters" }]} />
        <Button size="sm" variant="ghost" onClick={() => scrollRef.current?.scrollTo({ left: Math.max(0, todayX - 200), behavior: "smooth" })}>Today</Button>
        {rows.length > dated.length && <span className="faint db-cal-undated">{(rows.length - dated.length).toLocaleString()} without {start.name.toLowerCase()}</span>}
      </div>
      <div
        ref={(el) => {
          scrollRef.current = el;
          if (el && !el.dataset.scrolled) {
            el.dataset.scrolled = "1";
            el.scrollLeft = startX;
          }
        }}
        className="db-tl-scroll"
        data-embedded={embedded || undefined}
      >
        <div className="db-tl-inner" style={{ width: width + LABEL_W, height: v.getTotalSize() + 44 }}>
          <div className="db-tl-head" style={{ width: width + LABEL_W }}>
            <span className="db-tl-corner" style={{ width: LABEL_W }}>{titleProp(c).name}</span>
            {months.map((mo) => <span key={mo.x} className="db-tl-month" style={{ left: LABEL_W + mo.x, width: mo.w }}>{mo.w > 40 ? mo.label : ""}</span>)}
          </div>
          <span className="db-tl-today" style={{ left: LABEL_W + todayX + dayW / 2 }} aria-hidden />
          {v.getVirtualItems().map((vi) => {
            const { r, s } = dated[vi.index]!;
            const ds = dragState?.id === r.id ? dragState : null;
            const from = addDays(s.from, ds?.dFrom ?? 0);
            const to = addDays(s.to, ds?.dTo ?? 0);
            const x = daysBetween(range.from, from) * dayW;
            const w = Math.max(dayW, (daysBetween(from, to) + 1) * dayW);
            const color = (view.formats.length ? rowColor(view, c, res, r) : undefined) ?? c.color;
            return (
              <div key={r.id} className="db-tl-row" style={{ transform: `translateY(${vi.start}px)`, height: ROW, width: width + LABEL_W }}>
                <button className="db-tl-label truncate" style={{ width: LABEL_W }} onClick={() => openRecord(r.id)}>
                  <CellValue p={titleProp(c)} r={r} res={res} />
                </button>
                <ContextMenu items={recordMenu(r)}>
                  <span
                    className="db-tl-bar"
                    role="button"
                    tabIndex={0}
                    aria-label={`${res.text(r, titleProp(c)) || "Untitled"}: ${from} to ${to}`}
                    style={{ left: LABEL_W + x, width: w, "--row-tint": color } as React.CSSProperties}
                    data-dragging={!!ds || undefined}
                    onPointerDown={(e) => beginDrag(e, r, "move")}
                    onKeyDown={(e) => e.key === "Enter" && openRecord(r.id)}
                  >
                    <span className="truncate">{w > 60 ? res.text(r, titleProp(c)) : ""}</span>
                    {editable && <span className="db-tl-handle" onPointerDown={(e) => beginDrag(e, r, "end")} aria-hidden />}
                  </span>
                </ContextMenu>
                {w <= 60 && <span className="db-tl-after truncate" style={{ left: LABEL_W + x + w + 6 }} aria-hidden>{res.text(r, titleProp(c))}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
