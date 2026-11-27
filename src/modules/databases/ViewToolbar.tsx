import { useRef, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowDownUp, BarChart3, Calendar, Copy, Eye, EyeOff, Filter, GanttChart, GripVertical, LayoutGrid, Layers, List, ListTree, Paintbrush,
  Pencil, Plus, Search, Settings2, SquareKanban, Table2, Trash2, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ContextMenu, DropdownMenu, IconButton } from "@/design/ui";
import { updateCollection, updateView } from "@/data/store";
import { NO_VALUE_OPS, OP_LABEL, OPTION_COLORS, opsFor, PROPERTY_TYPES, VIEW_TYPES, newView, titleProp } from "@/domain/database";
import { newId } from "@/domain/ids";
import type { Collection, FilterOp, FilterRule, Id, PropertyDef, ViewDef, ViewType } from "@/domain/types";
import { OptionChip } from "./cells";
import { AddPropertyPanel, PropIcon } from "./PropertyMenu";

export const VIEW_ICON: Record<ViewType, LucideIcon> = {
  table: Table2, board: SquareKanban, list: List, gallery: LayoutGrid, calendar: Calendar, timeline: GanttChart, chart: BarChart3, tree: ListTree,
};

function ToolPopover({ icon: Icon, label, count, children, width = 360, tone }: { icon: LucideIcon; label: string; count?: number; children: ReactNode; width?: number; tone?: boolean }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="db-tool" data-active={tone || !!count || undefined} aria-label={count ? `${label} (${count})` : label}>
          <Icon size={14} strokeWidth={1.75} />
          <span className="db-tool-label">{label}</span>
          {!!count && <span className="db-tool-count tabular">{count}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu db-popover" style={{ width, maxWidth: "calc(100vw - 16px)" }} align="end" sideOffset={4} collisionPadding={8} onKeyDown={(e) => e.stopPropagation()}>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ---- View tabs ---------------------------------------------------------------------

export function ViewTabs({ c, active, onSelect }: { c: Collection; active: ViewDef; onSelect: (id: Id) => void }) {
  const [renaming, setRenaming] = useState<Id | null>(null);
  const addView = (type: ViewType) => {
    const v = newView(type, c);
    updateCollection(c.id, { views: [...c.views, v] }, "Add view");
    onSelect(v.id);
  };
  const remove = (id: Id) => {
    if (c.views.length < 2) return;
    const next = c.views.filter((v) => v.id !== id);
    updateCollection(c.id, { views: next }, "Delete view");
    if (id === active.id) onSelect(next[0]!.id);
  };
  const duplicate = (v: ViewDef) => {
    const copy = { ...v, id: newId(), name: `${v.name} copy` };
    const i = c.views.findIndex((x) => x.id === v.id);
    updateCollection(c.id, { views: [...c.views.slice(0, i + 1), copy, ...c.views.slice(i + 1)] }, "Duplicate view");
    onSelect(copy.id);
  };
  return (
    <div className="db-view-tabs" role="tablist" aria-label="Views">
      {c.views.map((v) => {
        const Icon = VIEW_ICON[v.type];
        return renaming === v.id ? (
          <input
            key={v.id}
            autoFocus
            className="input db-view-rename"
            defaultValue={v.name}
            aria-label="View name"
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setRenaming(null);
            }}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== v.name) updateView(c.id, v.id, { name }, "Rename view");
              setRenaming(null);
            }}
          />
        ) : (
          <ContextMenu
            key={v.id}
            items={[
              { label: "Rename", icon: Pencil, onSelect: () => setRenaming(v.id) },
              { label: "Duplicate", icon: Copy, onSelect: () => duplicate(v) },
              { type: "submenu", label: "Change layout", icon: Layers, items: VIEW_TYPES.map((t) => ({ label: t.label, icon: VIEW_ICON[t.type], checked: t.type === v.type, onSelect: () => {
                const fresh = newView(t.type, c);
                updateView(c.id, v.id, { type: t.type, groupBy: t.type === "board" ? v.groupBy ?? fresh.groupBy : v.groupBy, datePropId: v.datePropId ?? fresh.datePropId, coverPropId: v.coverPropId ?? fresh.coverPropId, parentPropId: v.parentPropId ?? fresh.parentPropId, chart: v.chart ?? fresh.chart }, "Change layout");
              } })) },
              { type: "separator" },
              { label: "Delete view", icon: Trash2, danger: true, disabled: c.views.length < 2, onSelect: () => remove(v.id) },
            ]}
          >
            <button role="tab" aria-selected={v.id === active.id} className="view-tab db-view-tab" onClick={() => onSelect(v.id)} onDoubleClick={() => setRenaming(v.id)}>
              <Icon size={13} strokeWidth={1.75} /> {v.name}
            </button>
          </ContextMenu>
        );
      })}
      <DropdownMenu
        trigger={<IconButton icon={Plus} label="Add view" size="sm" tooltip={false} />}
        items={[{ type: "label", label: "Add a view" }, ...VIEW_TYPES.map((t) => ({ label: t.label, icon: VIEW_ICON[t.type], onSelect: () => addView(t.type) }))]}
      />
    </div>
  );
}

// ---- Filter rules -------------------------------------------------------------------------

function defaultOp(p: PropertyDef): FilterOp {
  return opsFor(p)[0]!;
}

export function newRule(p: PropertyDef): FilterRule {
  return { id: newId(), propId: p.id, op: defaultOp(p) };
}

function OptionValuePicker({ p, value, onChange }: { p: PropertyDef; value: unknown; onChange: (v: unknown) => void }) {
  const sel = Array.isArray(value) ? (value as Id[]) : value ? [value as Id] : [];
  return (
    <DropdownMenu
      trigger={
        <button className="db-select db-rule-options">
          {sel.length ? sel.map((id) => p.options?.find((o) => o.id === id)).filter(Boolean).map((o) => <OptionChip key={o!.id} option={o!} />) : <span className="faint">Choose…</span>}
        </button>
      }
      items={(p.options ?? []).map((o) => ({ label: o.name, checked: sel.includes(o.id), onSelect: () => onChange(sel.includes(o.id) ? sel.filter((x) => x !== o.id) : [...sel, o.id]) }))}
    />
  );
}

export function RuleEditor({ c, rule, onChange, onRemove }: { c: Collection; rule: FilterRule; onChange: (r: FilterRule) => void; onRemove: () => void }) {
  const p = c.properties.find((x) => x.id === rule.propId);
  if (!p) return null;
  const ops = opsFor(p);
  const needsValue = !NO_VALUE_OPS.includes(rule.op);
  const daysOp = rule.op === "pastDays" || rule.op === "nextDays";
  const dated = PROPERTY_TYPES[p.type].dated;
  const optionType = (p.type === "select" || p.type === "status" || p.type === "multiSelect") && rule.op !== "isEmpty" && rule.op !== "isNotEmpty";
  return (
    <div className="db-rule">
      <select className="db-select" value={p.id} aria-label="Filter property" onChange={(e) => {
        const np = c.properties.find((x) => x.id === e.target.value)!;
        onChange({ ...rule, propId: np.id, op: defaultOp(np), value: undefined });
      }}>
        {c.properties.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <select className="db-select" value={rule.op} aria-label="Condition" onChange={(e) => onChange({ ...rule, op: e.target.value as FilterOp, value: NO_VALUE_OPS.includes(e.target.value as FilterOp) ? undefined : rule.value })}>
        {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
      </select>
      {needsValue && (optionType ? (
        <OptionValuePicker p={p} value={rule.value} onChange={(v) => onChange({ ...rule, value: rule.op === "is" || rule.op === "isNot" ? (v as Id[]).slice(-1)[0] : v })} />
      ) : (
        <input
          className="input db-rule-value"
          type={daysOp || PROPERTY_TYPES[p.type].numeric ? "number" : dated ? "date" : "text"}
          value={(rule.value as string | number | undefined) ?? ""}
          placeholder={daysOp ? "Days" : "Value"}
          aria-label="Filter value"
          onChange={(e) => onChange({ ...rule, value: e.target.type === "number" ? (e.target.value === "" ? undefined : Number(e.target.value)) : e.target.value })}
        />
      ))}
      <button className="db-chip-x" aria-label="Remove filter" onClick={onRemove}><X size={13} strokeWidth={2} /></button>
    </div>
  );
}

function FilterPanel({ c, view }: { c: Collection; view: ViewDef }) {
  const set = (filters: FilterRule[]) => updateView(c.id, view.id, { filters }, "Edit filters");
  return (
    <div className="db-panel">
      {view.filters.length > 1 && (
        <div className="db-panel-row">
          <span className="faint">Match</span>
          <select className="db-select" value={view.filterMode} aria-label="Match" onChange={(e) => updateView(c.id, view.id, { filterMode: e.target.value as "and" | "or" }, "Edit filters")}>
            <option value="and">all filters</option>
            <option value="or">any filter</option>
          </select>
        </div>
      )}
      {view.filters.map((f, i) => (
        <RuleEditor key={f.id} c={c} rule={f} onChange={(r) => set(view.filters.map((x, j) => (j === i ? r : x)))} onRemove={() => set(view.filters.filter((_, j) => j !== i))} />
      ))}
      {!view.filters.length && <p className="db-panel-empty faint">No filters. Every record shows in this view.</p>}
      <DropdownMenu
        trigger={<button className="btn btn-ghost btn-sm"><Plus strokeWidth={1.75} /> Add filter</button>}
        items={c.properties.map((p) => ({ label: p.name, onSelect: () => set([...view.filters, newRule(p)]) }))}
      />
    </div>
  );
}

function SortPanel({ c, view }: { c: Collection; view: ViewDef }) {
  const set = (sorts: ViewDef["sorts"]) => updateView(c.id, view.id, { sorts }, "Edit sort");
  const free = c.properties.filter((p) => !view.sorts.some((s) => s.propId === p.id));
  return (
    <div className="db-panel">
      {view.sorts.map((s, i) => (
        <div key={s.propId} className="db-rule">
          <select className="db-select" value={s.propId} aria-label="Sort property" onChange={(e) => set(view.sorts.map((x, j) => (j === i ? { ...x, propId: e.target.value } : x)))}>
            {c.properties.filter((p) => p.id === s.propId || free.includes(p)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="db-select" value={s.dir} aria-label="Direction" onChange={(e) => set(view.sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value as "asc" | "desc" } : x)))}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
          <button className="db-chip-x" aria-label="Remove sort" onClick={() => set(view.sorts.filter((_, j) => j !== i))}><X size={13} strokeWidth={2} /></button>
        </div>
      ))}
      {!view.sorts.length && <p className="db-panel-empty faint">Manual order. Drag rows to rearrange.</p>}
      {free.length > 0 && (
        <DropdownMenu
          trigger={<button className="btn btn-ghost btn-sm"><Plus strokeWidth={1.75} /> Add sort</button>}
          items={free.map((p) => ({ label: p.name, onSelect: () => set([...view.sorts, { propId: p.id, dir: "asc" }]) }))}
        />
      )}
    </div>
  );
}

function GroupPanel({ c, view }: { c: Collection; view: ViewDef }) {
  const options = c.properties.filter((p) => PROPERTY_TYPES[p.type].groupable || p.type === "text");
  return (
    <div className="db-panel">
      <div className="db-panel-row">
        <span className="faint">Group by</span>
        <select className="db-select" value={view.groupBy ?? ""} aria-label="Group by" onChange={(e) => updateView(c.id, view.id, { groupBy: e.target.value || null }, "Group view")}>
          {view.type !== "board" && <option value="">None</option>}
          {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {view.type === "board" && !options.some((p) => p.type === "select" || p.type === "status") && <p className="db-panel-empty faint">Add a select or status property for board columns.</p>}
    </div>
  );
}

function PropertiesPanel({ c, view }: { c: Collection; view: ViewDef }) {
  const [adding, setAdding] = useState(false);
  const dragFrom = useRef<Id | null>(null);
  const tp = titleProp(c);
  const shown = view.visible.filter((id) => c.properties.some((p) => p.id === id));
  const hidden = c.properties.filter((p) => p.id !== tp.id && !shown.includes(p.id));
  const set = (visible: Id[]) => updateView(c.id, view.id, { visible }, "Edit visible properties");
  if (adding) return <AddPropertyPanel c={c} viewId={view.id} onAdded={() => setAdding(false)} />;
  const row = (p: PropertyDef, on: boolean) => (
    <div
      key={p.id}
      className="db-prop-toggle"
      draggable={on}
      onDragStart={() => (dragFrom.current = p.id)}
      onDragOver={(e) => on && e.preventDefault()}
      onDrop={() => {
        const from = dragFrom.current;
        if (!from || from === p.id) return;
        const next = shown.filter((x) => x !== from);
        next.splice(next.indexOf(p.id), 0, from);
        set(next);
      }}
    >
      {on ? <GripVertical size={12} className="faint db-grip" aria-hidden /> : <span className="db-grip-space" />}
      <PropIcon type={p.type} />
      <span className="grow truncate">{p.name}</span>
      <button className="db-chip-x" aria-label={on ? `Hide ${p.name}` : `Show ${p.name}`} aria-pressed={on} onClick={() => set(on ? shown.filter((x) => x !== p.id) : [...shown, p.id])}>
        {on ? <Eye size={14} strokeWidth={1.75} /> : <EyeOff size={14} strokeWidth={1.75} />}
      </button>
    </div>
  );
  return (
    <div className="db-panel">
      <div className="db-prop-toggle"><span className="db-grip-space" /><PropIcon type="title" /><span className="grow truncate">{tp.name}</span><span className="faint">Always shown</span></div>
      {shown.map((id) => row(c.properties.find((p) => p.id === id)!, true))}
      {hidden.length > 0 && (
        <>
          <div className="menu-label db-panel-split">Hidden <button className="db-link-btn" onClick={() => set([...shown, ...hidden.map((p) => p.id)])}>Show all</button></div>
          {hidden.map((p) => row(p, false))}
        </>
      )}
      <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}><Plus strokeWidth={1.75} /> New property</button>
    </div>
  );
}

function FormatsPanel({ c, view }: { c: Collection; view: ViewDef }) {
  const set = (formats: ViewDef["formats"]) => updateView(c.id, view.id, { formats }, "Edit conditional colours");
  return (
    <div className="db-panel">
      <div className="menu-label">Colour rows when…</div>
      {view.formats.map((f, i) => (
        <div key={f.id} className="db-format">
          <button className="db-color-dot" style={{ background: f.color }} aria-label="Change colour" onClick={() => set(view.formats.map((x, j) => (j === i ? { ...x, color: OPTION_COLORS[(OPTION_COLORS.indexOf(x.color) + 1) % OPTION_COLORS.length]! } : x)))} />
          <RuleEditor c={c} rule={f.rule} onChange={(rule) => set(view.formats.map((x, j) => (j === i ? { ...x, rule } : x)))} onRemove={() => set(view.formats.filter((_, j) => j !== i))} />
        </div>
      ))}
      {!view.formats.length && <p className="db-panel-empty faint">Highlight records that match a condition, e.g. overdue or high priority. The first matching rule wins.</p>}
      <DropdownMenu
        trigger={<button className="btn btn-ghost btn-sm"><Plus strokeWidth={1.75} /> Add rule</button>}
        items={c.properties.map((p) => ({ label: p.name, onSelect: () => set([...view.formats, { id: newId(), rule: newRule(p), color: OPTION_COLORS[(view.formats.length + 8) % OPTION_COLORS.length]! }]) }))}
      />
    </div>
  );
}

function SettingsPanel({ c, view }: { c: Collection; view: ViewDef }) {
  const set = (patch: Partial<ViewDef>) => updateView(c.id, view.id, patch, "Edit view");
  const dateProps = c.properties.filter((p) => PROPERTY_TYPES[p.type].dated);
  const pick = (label: string, value: Id | null | undefined, list: PropertyDef[], onChange: (v: Id | null) => void, none = "None") => (
    <div className="db-panel-row">
      <span className="faint">{label}</span>
      <select className="db-select" value={value ?? ""} aria-label={label} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{none}</option>
        {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
  return (
    <div className="db-panel">
      {(view.type === "calendar" || view.type === "timeline") && pick(view.type === "timeline" ? "Start" : "Date", view.datePropId, dateProps, (v) => set({ datePropId: v }), "Choose a date property")}
      {view.type === "timeline" && pick("End", view.endPropId, dateProps.filter((p) => p.type !== "dateRange"), (v) => set({ endPropId: v }), "Same as start")}
      {view.type === "gallery" && pick("Card cover", view.coverPropId, c.properties.filter((p) => p.type === "file"), (v) => set({ coverPropId: v }))}
      {view.type === "tree" && pick("Parent", view.parentPropId, c.properties.filter((p) => p.type === "relation" && p.relation?.target === c.id), (v) => set({ parentPropId: v }), "Choose a self-relation")}
      {view.type === "tree" && !c.properties.some((p) => p.type === "relation" && p.relation?.target === c.id) && <p className="db-panel-empty faint">Trees nest records through a relation to this same database. Adding a sub-item creates one.</p>}
      {view.type === "chart" && view.chart && (
        <>
          <div className="db-panel-row">
            <span className="faint">Chart</span>
            <select className="db-select" value={view.chart.kind} aria-label="Chart type" onChange={(e) => set({ chart: { ...view.chart!, kind: e.target.value as "bar" | "line" | "donut" } })}>
              <option value="bar">Bar</option>
              <option value="line">Line</option>
              <option value="donut">Donut</option>
            </select>
          </div>
          {pick("Group by", view.chart.xPropId, c.properties.filter((p) => PROPERTY_TYPES[p.type].groupable || p.type === "text"), (v) => set({ chart: { ...view.chart!, xPropId: v } }), "Choose a property")}
          <div className="db-panel-row">
            <span className="faint">Value</span>
            <select className="db-select" value={view.chart.fn} aria-label="Value" onChange={(e) => set({ chart: { ...view.chart!, fn: e.target.value as "count" | "sum" | "average" } })}>
              <option value="count">Count of records</option>
              <option value="sum">Sum of</option>
              <option value="average">Average of</option>
            </select>
          </div>
          {view.chart.fn !== "count" && pick("Of", view.chart.yPropId, c.properties.filter((p) => PROPERTY_TYPES[p.type].numeric || p.type === "formula" || p.type === "rollup"), (v) => set({ chart: { ...view.chart!, yPropId: v } }), "Choose a number")}
        </>
      )}
      {(view.type === "table" || view.type === "list" || view.type === "board" || view.type === "gallery") && <FormatsPanel c={c} view={view} />}
    </div>
  );
}

export function ViewTools({ c, view, search, onSearch }: { c: Collection; view: ViewDef; search: string; onSearch: (s: string) => void }) {
  const [searching, setSearching] = useState(!!search);
  const groupable = view.type === "table" || view.type === "list" || view.type === "board";
  const hasSettings = view.type !== "list" || true;
  return (
    <div className="db-tools">
      {searching ? (
        <span className="db-search">
          <Search size={13} strokeWidth={1.75} />
          <input
            autoFocus className="db-search-input" placeholder="Search records…" value={search} aria-label="Search records"
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") (onSearch(""), setSearching(false));
            }}
            onBlur={() => !search && setSearching(false)}
          />
        </span>
      ) : (
        <IconButton icon={Search} label="Search records" size="sm" onClick={() => setSearching(true)} />
      )}
      <ToolPopover icon={Filter} label="Filter" count={view.filters.length} width={460}><FilterPanel c={c} view={view} /></ToolPopover>
      <ToolPopover icon={ArrowDownUp} label="Sort" count={view.sorts.length}><SortPanel c={c} view={view} /></ToolPopover>
      {groupable && <ToolPopover icon={Layers} label="Group" tone={!!view.groupBy && view.type !== "board"} width={300}><GroupPanel c={c} view={view} /></ToolPopover>}
      {view.type !== "chart" && <ToolPopover icon={Eye} label="Properties" width={300}><PropertiesPanel c={c} view={view} /></ToolPopover>}
      {hasSettings && <ToolPopover icon={view.formats.length ? Paintbrush : Settings2} label="Layout" count={view.formats.length} width={460}><SettingsPanel c={c} view={view} /></ToolPopover>}
    </div>
  );
}
