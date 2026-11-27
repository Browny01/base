import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, GripVertical, Maximize2, Plus } from "lucide-react";
import { DropdownMenu } from "@/design/ui";
import { createRecord, moveRecord, setPropertyOptions, setRecordValue, updateView } from "@/data/store";
import {
  aggregateLabel, aggregatesFor, aggregateValues, formatValue, isPercentAgg, parseInput, PROPERTY_TYPES, titleProp, rowColor, valuesFromFilters,
  type GroupDef, type Resolver,
} from "@/domain/database";
import type { AggregateFn, Collection, DbRecord, Id, PropertyDef, ViewDef } from "@/domain/types";
import { toast } from "@/state/toasts";
import { EditableCell, INLINE_TYPES, openRecord } from "./cells";
import { AddPropertyButton, PropIcon, PropertyPopover } from "./PropertyMenu";
import { newRule } from "./ViewToolbar";

const ROW_H = 34;
const SELECT_W = 36;
const MIN_W = 80;
const DEFAULT_W: Partial<Record<PropertyDef["type"], number>> = { title: 260, checkbox: 96, rating: 120, number: 120, currency: 130, date: 150, progress: 150, createdTime: 170, modifiedTime: 170 };
export const colWidth = (view: ViewDef, p: PropertyDef) => view.widths[p.id] ?? DEFAULT_W[p.type] ?? 180;

type Item = { kind: "row"; r: DbRecord } | { kind: "group"; g: GroupDef & { rows: DbRecord[] }; collapsed: boolean } | { kind: "add"; group?: GroupDef };

export interface DbViewProps {
  c: Collection;
  view: ViewDef;
  rows: DbRecord[];
  groups: Array<GroupDef & { rows: DbRecord[] }> | null;
  res: Resolver;
  selection: Set<Id>;
  setSelection: (s: Set<Id>) => void;
  /** Embedded views cap their height. */
  embedded?: boolean;
}

/** New record that satisfies the view's filters and, when grouped, lands in the group. */
export function addRecordIn(c: Collection, view: ViewDef, group?: GroupDef, extra: Record<string, unknown> = {}) {
  const values = { ...valuesFromFilters(c, view), ...extra };
  if (group && view.groupBy && group.value !== undefined) values[view.groupBy] = group.value;
  return createRecord(c.id, values);
}

export function TableView({ c, view, rows, groups, res, selection, setSelection, embedded }: DbViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const tp = titleProp(c);
  const cols = useMemo(() => [tp, ...view.visible.map((id) => c.properties.find((p) => p.id === id)).filter((p): p is PropertyDef => !!p && p.id !== tp.id)], [c.properties, view.visible, tp]);
  const [liveWidths, setLiveWidths] = useState<Record<Id, number> | null>(null);
  const widthOf = (p: PropertyDef) => liveWidths?.[p.id] ?? colWidth(view, p);
  const template = `${SELECT_W}px ${cols.map((p) => `${widthOf(p)}px`).join(" ")} minmax(48px, 1fr)`;
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(view.collapsed ?? []));
  const [active, setActive] = useState<{ id: Id; col: number } | null>(null);
  const [editing, setEditing] = useState<{ initial?: string } | null>(null);
  const [menuFor, setMenuFor] = useState<Id | null>(null);
  const lastClicked = useRef<Id | null>(null);
  const dragRow = useRef<Id | null>(null);
  const dragCol = useRef<Id | null>(null);
  const manual = !view.sorts.length;

  const items: Item[] = useMemo(() => {
    if (!groups) return [...rows.map((r) => ({ kind: "row" as const, r })), { kind: "add" as const }];
    const out: Item[] = [];
    for (const g of groups) {
      const isCollapsed = collapsed.has(g.key);
      out.push({ kind: "group", g, collapsed: isCollapsed });
      if (!isCollapsed) {
        for (const r of g.rows) out.push({ kind: "row", r });
        out.push({ kind: "add", group: g });
      }
    }
    return out;
  }, [rows, groups, collapsed]);
  const rowIndex = useMemo(() => {
    const m = new Map<Id, number>();
    items.forEach((it, i) => it.kind === "row" && !m.has(it.r.id) && m.set(it.r.id, i));
    return m;
  }, [items]);

  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]!.kind === "group" ? 38 : ROW_H),
    overscan: 10,
    // The sticky header sits above the rows inside the same scroll container.
    scrollMargin: ROW_H,
    getItemKey: (i) => {
      const it = items[i]!;
      return it.kind === "row" ? `r:${it.r.id}:${i}` : it.kind === "group" ? `g:${it.g.key}` : `a:${it.group?.key ?? ""}`;
    },
  });

  const focusGrid = () => scrollRef.current?.focus({ preventScroll: true });
  const activate = useCallback((id: Id, col: number, edit?: { initial?: string } | null) => {
    setActive({ id, col });
    setEditing(edit ?? null);
    const i = rowIndex.get(id);
    if (i !== undefined) v.scrollToIndex(i, { align: "auto" });
  }, [rowIndex, v]);

  const addRow = (group?: GroupDef) => {
    const r = addRecordIn(c, view, group);
    requestAnimationFrame(() => activate(r.id, 0, {}));
  };

  // Moves the active cell; rows are the flattened record items.
  const move = (dRow: number, dCol: number) => {
    if (!active) return;
    const recIdx = items.map((it, i) => (it.kind === "row" ? i : -1)).filter((i) => i >= 0);
    const cur = rowIndex.get(active.id);
    const pos = cur === undefined ? 0 : recIdx.indexOf(cur);
    const nextPos = Math.max(0, Math.min(recIdx.length - 1, pos + dRow));
    const it = items[recIdx[nextPos]!];
    const col = Math.max(0, Math.min(cols.length - 1, active.col + dCol));
    if (it?.kind === "row") activate(it.r.id, col);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keys typed after editing starts but before the input has mounted go into it.
    if (editing && e.target === scrollRef.current && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      setEditing((ed) => ({ initial: (ed?.initial ?? "") + e.key }));
      return;
    }
    if (!active || editing) return;
    const p = cols[active.col];
    const rec = rows.find((r) => r.id === active.id) ?? groups?.flatMap((g) => g.rows).find((r) => r.id === active.id);
    if (!p || !rec) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "ArrowDown") (e.preventDefault(), move(1, 0));
    else if (e.key === "ArrowUp") (e.preventDefault(), move(-1, 0));
    else if (e.key === "ArrowRight" || (e.key === "Tab" && !e.shiftKey)) (e.preventDefault(), move(0, 1));
    else if (e.key === "ArrowLeft" || (e.key === "Tab" && e.shiftKey)) (e.preventDefault(), move(0, -1));
    else if (e.key === "Enter" && e.shiftKey) (e.preventDefault(), openRecord(rec.id));
    else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      if (p.type === "checkbox") setRecordValue(rec.id, p.id, rec.values[p.id] !== true);
      else if (!PROPERTY_TYPES[p.type].computed && p.type !== "rating") setEditing({});
    } else if (e.key === " " && p.type === "checkbox") (e.preventDefault(), setRecordValue(rec.id, p.id, rec.values[p.id] !== true));
    else if ((e.key === "Backspace" || e.key === "Delete") && !PROPERTY_TYPES[p.type].computed && p.type !== "title") (e.preventDefault(), setRecordValue(rec.id, p.id, null, `Clear ${p.name}`));
    else if (e.key === "Escape") (setActive(null), setSelection(new Set()));
    else if (mod && e.key === "c") {
      e.preventDefault();
      void navigator.clipboard?.writeText(res.text(rec, p)).catch(() => {});
    } else if (mod && e.key === "v" && !PROPERTY_TYPES[p.type].computed) {
      e.preventDefault();
      void navigator.clipboard?.readText().then((text) => {
        const parsed = parseInput(p, text, res.ctx);
        if (!parsed) return;
        if (parsed.options) setPropertyOptions(c.id, p.id, parsed.options);
        setRecordValue(rec.id, p.id, parsed.value, `Paste into ${p.name}`);
      }).catch(() => toast({ title: "Clipboard isn't available here", tone: "danger" }));
    } else if (e.key.length === 1 && !mod && !e.altKey && INLINE_TYPES.has(p.type)) {
      e.preventDefault();
      setEditing({ initial: e.key });
    }
  };

  const toggleSelect = (id: Id, shift: boolean) => {
    const next = new Set(selection);
    if (shift && lastClicked.current) {
      const flat = items.filter((it): it is { kind: "row"; r: DbRecord } => it.kind === "row").map((it) => it.r.id);
      const a = flat.indexOf(lastClicked.current);
      const b = flat.indexOf(id);
      if (a >= 0 && b >= 0) for (const x of flat.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x);
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    lastClicked.current = id;
    setSelection(next);
  };
  const allIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allSelected = allIds.length > 0 && allIds.every((id) => selection.has(id));

  // Column resize: live width while dragging, saved on release.
  const startResize = (e: React.PointerEvent, p: PropertyDef) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const start = widthOf(p);
    let w = start;
    const onMove = (ev: PointerEvent) => {
      w = Math.max(MIN_W, Math.min(800, start + ev.clientX - startX));
      setLiveWidths((cur) => ({ ...(cur ?? {}), [p.id]: w }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (w !== start) updateView(c.id, view.id, { widths: { ...view.widths, [p.id]: Math.round(w) } }, "Resize column");
      setLiveWidths(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const dropColumn = (target: Id) => {
    const from = dragCol.current;
    dragCol.current = null;
    if (!from || from === target || target === tp.id || from === tp.id) return;
    const next = view.visible.filter((x) => x !== from);
    next.splice(next.indexOf(target), 0, from);
    updateView(c.id, view.id, { visible: next }, "Reorder columns");
  };

  const toggleGroup = (key: string) => {
    const next = new Set(collapsed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setCollapsed(next);
    updateView(c.id, view.id, { collapsed: [...next] }, "Collapse group");
  };

  useEffect(() => {
    if (active && !rowIndex.has(active.id)) setActive(null);
  }, [rowIndex, active]);

  // The toolbar's New button: add a row here and focus its title.
  useEffect(() => {
    const name = `db:new:${c.id}:${view.id}`;
    const fn = () => addRow();
    window.addEventListener(name, fn);
    return () => window.removeEventListener(name, fn);
  });

  const totalW = SELECT_W + cols.reduce((s, p) => s + widthOf(p), 0) + 48;

  return (
    <div
      ref={scrollRef}
      className="db-table-scroll"
      data-embedded={embedded || undefined}
      tabIndex={-1}
      role="grid"
      aria-label={`${c.name}: ${view.name}`}
      aria-rowcount={rows.length + 1}
      onKeyDown={onKeyDown}
    >
      <div className="db-table" style={{ minWidth: totalW }}>
        <div className="db-row db-head" role="row" style={{ gridTemplateColumns: template }}>
          <span className="db-cell db-select-cell" role="columnheader">
            <input type="checkbox" className="db-row-check" aria-label="Select all" checked={allSelected} onChange={() => setSelection(allSelected ? new Set() : new Set(allIds))} />
          </span>
          {cols.map((p, ci) => (
            <span
              key={p.id}
              role="columnheader"
              className="db-cell db-head-cell"
              data-sticky={ci === 0 || undefined}
              draggable={p.id !== tp.id}
              onDragStart={(e) => (dragCol.current = p.id, e.dataTransfer.effectAllowed = "move")}
              onDragOver={(e) => dragCol.current && e.preventDefault()}
              onDrop={() => dropColumn(p.id)}
            >
              <PropertyPopover
                c={c}
                p={p}
                res={res}
                open={menuFor === p.id}
                onOpenChange={(o) => setMenuFor(o ? p.id : null)}
                actions={{
                  onSort: (dir) => updateView(c.id, view.id, { sorts: [{ propId: p.id, dir }, ...view.sorts.filter((s) => s.propId !== p.id)] }, "Sort"),
                  onFilter: () => updateView(c.id, view.id, { filters: [...view.filters, newRule(p)] }, "Add filter"),
                  onHide: () => updateView(c.id, view.id, { visible: view.visible.filter((x) => x !== p.id) }, "Hide property"),
                }}
              >
                <button className="db-head-btn">
                  <PropIcon type={p.type} />
                  <span className="truncate">{p.name}</span>
                  {view.sorts.find((s) => s.propId === p.id) && <span className="db-sort-mark" aria-label={`Sorted ${view.sorts.find((s) => s.propId === p.id)!.dir === "asc" ? "ascending" : "descending"}`}>{view.sorts.find((s) => s.propId === p.id)!.dir === "asc" ? "↑" : "↓"}</span>}
                </button>
              </PropertyPopover>
              <span className="db-resize" role="separator" aria-orientation="vertical" aria-label={`Resize ${p.name}`} onPointerDown={(e) => startResize(e, p)} />
            </span>
          ))}
          <span className="db-cell db-head-cell" role="columnheader">
            <AddPropertyButton c={c} viewId={view.id} onAdded={(p) => (p.type === "formula" || p.type === "rollup" || p.type === "select" || p.type === "status" || p.type === "multiSelect") && setMenuFor(p.id)} />
          </span>
        </div>

        <div className="vrows" style={{ height: v.getTotalSize() }}>
          {v.getVirtualItems().map((vi) => {
            const it = items[vi.index]!;
            const style = { transform: `translateY(${vi.start - ROW_H}px)`, height: vi.size };
            if (it.kind === "group") {
              return (
                <div key={vi.key} className="db-group-row" style={style}>
                  <button className="db-group-toggle" aria-expanded={!it.collapsed} onClick={() => toggleGroup(it.g.key)}>
                    {it.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    {it.g.color ? <span className="db-chip" style={{ "--chip": it.g.color } as React.CSSProperties}>{it.g.label}</span> : <span className="db-group-label">{it.g.label}</span>}
                    <span className="faint tabular">{it.g.rows.length.toLocaleString()}</span>
                  </button>
                </div>
              );
            }
            if (it.kind === "add") {
              return (
                <div key={vi.key} className="db-add-row" style={style}>
                  <button className="db-add-row-btn" onClick={() => addRow(it.group)}><Plus size={14} strokeWidth={1.75} /> New</button>
                </div>
              );
            }
            return (
              <TableRow
                key={vi.key}
                c={c}
                r={it.r}
                cols={cols}
                template={template}
                style={style}
                res={res}
                selected={selection.has(it.r.id)}
                color={view.formats.length ? rowColor(view, c, res, it.r) : undefined}
                activeCol={active?.id === it.r.id ? active.col : -1}
                editing={active?.id === it.r.id ? editing : null}
                draggable={manual && !groups}
                onSelect={(shift) => toggleSelect(it.r.id, shift)}
                onActivate={(col, edit) => activate(it.r.id, col, edit)}
                onEditDone={(m) => {
                  setEditing(null);
                  // Keep keyboard focus in the grid so typing continues in the next cell.
                  focusGrid();
                  requestAnimationFrame(() => {
                    const ae = document.activeElement;
                    if (!ae || ae === document.body) focusGrid();
                  });
                  if (m === "down") move(1, 0);
                  else if (m === "right") move(0, 1);
                  else if (m === "left") move(0, -1);
                }}
                onDragStart={() => (dragRow.current = it.r.id)}
                onDrop={() => {
                  const from = dragRow.current;
                  dragRow.current = null;
                  if (!from || from === it.r.id) return;
                  const i = rows.findIndex((x) => x.id === it.r.id);
                  const fi = rows.findIndex((x) => x.id === from);
                  const before = fi < i ? rows[i] : rows[i - 1];
                  const after = fi < i ? rows[i + 1] : rows[i];
                  moveRecord(from, before?.id === from ? undefined : before, after?.id === from ? undefined : after);
                }}
              />
            );
          })}
        </div>

        <TableFooter c={c} view={view} cols={cols} rows={rows} res={res} template={template} />
      </div>
    </div>
  );
}

const TableRow = memo(function TableRow({
  c, r, cols, template, style, res, selected, color, activeCol, editing, draggable, onSelect, onActivate, onEditDone, onDragStart, onDrop,
}: {
  c: Collection; r: DbRecord; cols: PropertyDef[]; template: string; style: React.CSSProperties; res: Resolver; selected: boolean; color?: string;
  activeCol: number; editing: { initial?: string } | null; draggable: boolean;
  onSelect: (shift: boolean) => void; onActivate: (col: number, edit?: { initial?: string } | null) => void; onEditDone: (m?: "down" | "right" | "left") => void;
  onDragStart: () => void; onDrop: () => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      className="db-row"
      role="row"
      aria-selected={selected}
      data-color={color ? true : undefined}
      data-drop={over || undefined}
      style={{ ...style, gridTemplateColumns: template, ...(color ? { "--row-tint": color } : {}) } as React.CSSProperties}
      onDragOver={(e) => draggable && (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={() => (setOver(false), onDrop())}
    >
      <span className="db-cell db-select-cell" role="gridcell">
        {draggable && (
          <span className="db-row-grip" draggable onDragStart={(e) => (e.dataTransfer.effectAllowed = "move", onDragStart())} aria-hidden>
            <GripVertical size={12} />
          </span>
        )}
        <input type="checkbox" className="db-row-check" aria-label={`Select ${res.text(r, cols[0]!) || "Untitled"}`} checked={selected} onChange={() => {}} onClick={(e) => onSelect(e.shiftKey)} />
      </span>
      {cols.map((p, ci) => (
        <span
          key={p.id}
          role="gridcell"
          className="db-td"
          data-active={activeCol === ci || undefined}
          data-sticky={ci === 0 || undefined}
          onMouseDown={() => activeCol !== ci && onActivate(ci)}
        >
          <EditableCell
            c={c}
            p={p}
            r={r}
            res={res}
            editing={activeCol === ci && !!editing}
            initial={activeCol === ci ? editing?.initial : undefined}
            onEditingChange={(e) => (e ? onActivate(ci, {}) : onEditDone())}
            onDone={onEditDone}
          />
          {ci === 0 && (
            <button className="db-open" onClick={(e) => openRecord(r.id, { newTab: e.metaKey || e.ctrlKey })} aria-label={`Open ${res.text(r, p) || "Untitled"}`} title="Open (Shift+Enter)">
              <Maximize2 size={11} strokeWidth={2} /> Open
            </button>
          )}
        </span>
      ))}
      <span className="db-cell" />
    </div>
  );
});

function TableFooter({ c, view, cols, rows, res, template }: { c: Collection; view: ViewDef; cols: PropertyDef[]; rows: DbRecord[]; res: Resolver; template: string }) {
  const values = useMemo(() => {
    const out = new Map<Id, string>();
    for (const p of cols) {
      const fn = view.aggregates[p.id];
      if (!fn || fn === "none") continue;
      const vals = rows.map((r) => (p.type === "currency" ? res.fvalue(r, p) : p.type === "checkbox" ? r.values[p.id] === true : res.fvalue(r, p)));
      const v = aggregateValues(fn, vals as never, p.type);
      let text: string;
      if (v === null) text = "—";
      else if (isPercentAgg(fn)) text = `${Math.round((v as number) * 100)}%`;
      else if (typeof v === "number" && (fn === "sum" || fn === "average" || fn === "median" || fn === "min" || fn === "max" || fn === "range") && (p.type === "currency")) text = formatValue(p, Math.round(v * 10 ** (p.decimals ?? 2)), res.ctx);
      else if (typeof v === "number") text = v.toLocaleString(undefined, { maximumFractionDigits: 2 });
      else if (v instanceof Date) text = v.toLocaleDateString();
      else text = String(v);
      out.set(p.id, text);
    }
    return out;
  }, [cols, rows, res, view.aggregates]);
  return (
    <div className="db-row db-foot" role="row" style={{ gridTemplateColumns: template }}>
      <span className="db-cell" />
      {cols.map((p, ci) => {
        const fn: AggregateFn = view.aggregates[p.id] ?? "none";
        return (
          <span key={p.id} className="db-cell db-foot-cell" data-sticky={ci === 0 || undefined}>
            <DropdownMenu
              trigger={
                <button className="db-agg" aria-label={`Calculate ${p.name}`}>
                  {fn === "none" ? <span className="db-agg-hint">{ci === 0 ? `${rows.length.toLocaleString()} records` : "Calculate"}</span> : <><span className="faint">{aggregateLabel(fn)}</span> <span className="tabular">{values.get(p.id)}</span></>}
                </button>
              }
              items={aggregatesFor(p.type).map((f) => ({ label: aggregateLabel(f), checked: f === fn, onSelect: () => updateView(c.id, view.id, { aggregates: { ...view.aggregates, [p.id]: f } }, "Change calculation") }))}
            />
          </span>
        );
      })}
      <span className="db-cell" />
    </div>
  );
}
