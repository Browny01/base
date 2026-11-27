import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, Dot, ListTree, Plus } from "lucide-react";
import { Button, ContextMenu } from "@/design/ui";
import { addProperty, createRecord, setRecordValue, updateView } from "@/data/store";
import { formatCurrency, groupKeysOf, groupsFor, newProperty, OPTION_COLORS, titleProp, toStr, valuesFromFilters, isEmptyValue } from "@/domain/database";
import { toNum } from "@/domain/formula";
import type { DbRecord, Id, PropertyDef } from "@/domain/types";
import { CellValue, openRecord } from "./cells";
import { recordMenu } from "./CardViews";
import type { DbViewProps } from "./TableView";

// ---- Chart ------------------------------------------------------------------------

interface Datum {
  key: string;
  label: string;
  value: number;
  color?: string;
}

export function ChartView({ c, view, rows, res }: DbViewProps) {
  const cfg = view.chart;
  const x = cfg?.xPropId ? c.properties.find((p) => p.id === cfg.xPropId) : undefined;
  const y = cfg?.yPropId ? c.properties.find((p) => p.id === cfg.yPropId) : undefined;
  const [hover, setHover] = useState<string | null>(null);
  const data: Datum[] = useMemo(() => {
    if (!cfg || !x) return [];
    const sums = new Map<string, { n: number; sum: number }>();
    for (const r of rows) {
      const yv = y ? res.fvalue(r, y) : null;
      const num = y && !isEmptyValue(yv) ? toNum(yv as never) : null;
      for (const k of groupKeysOf(x, res, r)) {
        const s = sums.get(k) ?? sums.set(k, { n: 0, sum: 0 }).get(k)!;
        if (cfg.fn === "count") s.n++;
        else if (num !== null && Number.isFinite(num)) (s.n++, (s.sum += num));
      }
    }
    const defs = groupsFor(x, new Set(sums.keys()), res);
    return defs.filter((g) => sums.has(g.key)).map((g) => {
      const s = sums.get(g.key)!;
      const value = cfg.fn === "count" ? s.n : cfg.fn === "sum" ? s.sum : s.n ? s.sum / s.n : 0;
      return { key: g.key, label: g.label, value, color: g.color };
    });
  }, [cfg, x, y, rows, res]);
  if (!cfg || !x) return <div className="db-view-empty faint">Choose a property to group by in Layout.</div>;
  if (cfg.fn !== "count" && !y) return <div className="db-view-empty faint">Choose a number property to {cfg.fn === "sum" ? "sum" : "average"} in Layout.</div>;
  if (!data.length) return <div className="db-view-empty faint">No records to chart yet.</div>;
  const measure = cfg.fn === "count" ? "Records" : `${cfg.fn === "sum" ? "Sum" : "Average"} of ${y!.name}`;
  const fmt = (n: number) => (y?.type === "currency" && cfg.fn !== "count" ? formatCurrency(Math.round(n * 10 ** (y.decimals ?? 2)), y.currency, y.decimals ?? 2) : n.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  const max = Math.max(...data.map((d) => d.value), 0) || 1;
  const title = `${measure} by ${x.name}`;

  if (cfg.kind === "donut") {
    const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
    const R = 80;
    const r0 = 52;
    let a = -Math.PI / 2;
    const arcs = data.map((d, i) => {
      const frac = Math.max(0, d.value) / total;
      const a0 = a;
      const a1 = a + frac * Math.PI * 2;
      a = a1;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const pt = (ang: number, rad: number) => `${100 + rad * Math.cos(ang)} ${100 + rad * Math.sin(ang)}`;
      const path = frac >= 0.9999
        ? `M ${pt(0, R)} A ${R} ${R} 0 1 1 ${pt(Math.PI, R)} A ${R} ${R} 0 1 1 ${pt(0, R)} M ${pt(0, r0)} A ${r0} ${r0} 0 1 0 ${pt(Math.PI, r0)} A ${r0} ${r0} 0 1 0 ${pt(0, r0)} Z`
        : `M ${pt(a0, R)} A ${R} ${R} 0 ${large} 1 ${pt(a1, R)} L ${pt(a1, r0)} A ${r0} ${r0} 0 ${large} 0 ${pt(a0, r0)} Z`;
      return { d, path, color: d.color ?? OPTION_COLORS[(i + 1) % OPTION_COLORS.length]!, frac };
    });
    const hv = data.find((d) => d.key === hover);
    return (
      <figure className="db-chart">
        <figcaption className="db-chart-title">{title}</figcaption>
        <div className="db-donut-wrap">
          <svg viewBox="0 0 200 200" className="db-donut" role="img" aria-label={title}>
            {arcs.map((ar) => (
              <path key={ar.d.key} d={ar.path} fill={ar.color} fillRule="evenodd" stroke="var(--bg-content)" strokeWidth={2} opacity={hover && hover !== ar.d.key ? 0.45 : 1} onMouseEnter={() => setHover(ar.d.key)} onMouseLeave={() => setHover(null)}>
                <title>{`${ar.d.label}: ${fmt(ar.d.value)} (${Math.round(ar.frac * 100)}%)`}</title>
              </path>
            ))}
            <text x="100" y="96" textAnchor="middle" className="db-donut-total">{fmt(hv ? hv.value : total)}</text>
            <text x="100" y="116" textAnchor="middle" className="db-donut-sub">{hv ? hv.label : cfg.fn === "count" ? "records" : "total"}</text>
          </svg>
          <ul className="db-legend">
            {arcs.map((ar) => (
              <li key={ar.d.key} onMouseEnter={() => setHover(ar.d.key)} onMouseLeave={() => setHover(null)} data-dim={hover && hover !== ar.d.key ? true : undefined}>
                <span className="db-legend-swatch" style={{ background: ar.color }} />
                <span className="truncate grow">{ar.d.label}</span>
                <span className="tabular">{fmt(ar.d.value)}</span>
                <span className="faint tabular">{Math.round(ar.frac * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      </figure>
    );
  }

  if (cfg.kind === "line") {
    const W = 640;
    const H = 240;
    const pad = { l: 48, r: 16, t: 12, b: 36 };
    const step = data.length > 1 ? (W - pad.l - pad.r) / (data.length - 1) : 0;
    const yOf = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
    const pts = data.map((d, i) => ({ d, x: pad.l + i * step + (data.length === 1 ? (W - pad.l - pad.r) / 2 : 0), y: yOf(d.value) }));
    const ticks = [0, 0.5, 1].map((f) => max * f);
    const hv = pts.find((p) => p.d.key === hover);
    const every = Math.ceil(data.length / 10);
    return (
      <figure className="db-chart">
        <figcaption className="db-chart-title">{title}</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} className="db-line" role="img" aria-label={title}>
          {ticks.map((tv) => (
            <g key={tv}>
              <line x1={pad.l} x2={W - pad.r} y1={yOf(tv)} y2={yOf(tv)} className="db-grid" />
              <text x={pad.l - 8} y={yOf(tv) + 4} textAnchor="end" className="db-axis">{fmt(tv)}</text>
            </g>
          ))}
          <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => (
            <g key={p.d.key}>
              {i % every === 0 && <text x={p.x} y={H - 14} textAnchor="middle" className="db-axis">{p.d.label.length > 12 ? `${p.d.label.slice(0, 11)}…` : p.d.label}</text>}
              <circle cx={p.x} cy={p.y} r={hover === p.d.key ? 5 : 4} fill="var(--accent)" stroke="var(--bg-content)" strokeWidth={2} />
              <rect x={p.x - Math.max(step, 16) / 2} y={pad.t} width={Math.max(step, 16)} height={H - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(p.d.key)} onMouseLeave={() => setHover(null)} />
            </g>
          ))}
          {hv && <line x1={hv.x} x2={hv.x} y1={pad.t} y2={H - pad.b} className="db-crosshair" />}
        </svg>
        <div className="db-chart-tip" role="status">{hv ? <><strong>{hv.d.label}</strong> <span className="tabular">{fmt(hv.d.value)}</span></> : <span className="faint">Hover a point for its value</span>}</div>
      </figure>
    );
  }

  // Horizontal bars: category labels stay readable at any count.
  return (
    <figure className="db-chart">
      <figcaption className="db-chart-title">{title}</figcaption>
      <div className="db-bars" role="list" aria-label={title}>
        {data.map((d) => (
          <div key={d.key} className="db-bar-row" role="listitem" data-dim={hover && hover !== d.key ? true : undefined} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)}>
            <span className="db-bar-label truncate" title={d.label}>{d.label}</span>
            <span className="db-bar-track">
              <span className="db-bar-fill" style={{ width: `${Math.max(0, d.value / max) * 100}%` }} />
            </span>
            <span className="db-bar-value tabular">{fmt(d.value)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

// ---- Tree ---------------------------------------------------------------------------

type TreeItem = { r: DbRecord; depth: number; hasKids: boolean };

export function TreeView({ c, view, rows, res, embedded }: DbViewProps) {
  const parentProp = view.parentPropId ? c.properties.find((p) => p.id === view.parentPropId) : undefined;
  const [open, setOpen] = useState<Set<Id>>(() => new Set());
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Id | null>(null);
  const tp = titleProp(c);
  const props = useMemo(() => view.visible.map((id) => c.properties.find((p) => p.id === id)).filter((p): p is PropertyDef => !!p && p.id !== tp.id && p.id !== parentProp?.id && p.id !== parentProp?.relation?.reversePropId).slice(0, 3), [c, view, tp, parentProp]);
  const { kids, roots, parentOf } = useMemo(() => {
    const inView = new Set(rows.map((r) => r.id));
    const kids = new Map<Id, DbRecord[]>();
    const parentOf = new Map<Id, Id>();
    const roots: DbRecord[] = [];
    for (const r of rows) {
      const ids = parentProp ? (r.values[parentProp.id] as Id[] | undefined) : undefined;
      const parent = ids?.find((id) => inView.has(id) && id !== r.id);
      if (parent) {
        parentOf.set(r.id, parent);
        (kids.get(parent) ?? kids.set(parent, []).get(parent)!).push(r);
      } else roots.push(r);
    }
    return { kids, roots, parentOf };
  }, [rows, parentProp]);
  const items = useMemo(() => {
    const out: TreeItem[] = [];
    const seen = new Set<Id>();
    const walk = (list: DbRecord[], depth: number) => {
      for (const r of list) {
        if (seen.has(r.id)) continue; // cycles render once
        seen.add(r.id);
        const k = kids.get(r.id);
        out.push({ r, depth, hasKids: !!k?.length });
        if (k && open.has(r.id)) walk(k, depth + 1);
      }
    };
    walk(roots, 0);
    return out;
  }, [roots, kids, open]);
  const v = useVirtualizer({ count: items.length, getScrollElement: () => ref.current, estimateSize: () => 34, overscan: 10 });

  const setup = () => {
    const parent = addProperty(c.id, newProperty("relation", "Parent", { relation: { target: c.id, reversePropId: null, limit: 1 } }), { twoWay: true, viewId: "none" });
    updateView(c.id, view.id, { parentPropId: parent.id }, "Set up tree");
  };
  if (!parentProp) {
    return (
      <div className="db-view-empty">
        <ListTree size={20} strokeWidth={1.5} className="faint" />
        <p className="faint">A tree nests records under a parent record from this database.</p>
        <Button size="sm" variant="secondary" onClick={setup}>Add a Parent property</Button>
      </div>
    );
  }
  const isDescendant = (id: Id, of: Id) => {
    for (let cur = parentOf.get(id), n = 0; cur && n < 1000; cur = parentOf.get(cur), n++) if (cur === of) return true;
    return false;
  };
  const reparent = (id: Id, parent: Id | null) => {
    if (parent === id || (parent && isDescendant(parent, id))) return;
    setRecordValue(id, parentProp.id, parent ? [parent] : [], parent ? "Move under" : "Move to top level");
    if (parent) setOpen((o) => new Set(o).add(parent));
  };
  const addChild = (parent: Id | null) => {
    const r = createRecord(c.id, { ...valuesFromFilters(c, view), ...(parent ? { [parentProp.id]: [parent] } : {}) });
    if (parent) setOpen((o) => new Set(o).add(parent));
    openRecord(r.id);
  };
  return (
    <div ref={ref} className="db-list-scroll" data-embedded={embedded || undefined} onDragOver={(e) => e.preventDefault()} onDrop={() => drag.current && reparent(drag.current, null)}>
      <div className="vrows" style={{ height: v.getTotalSize() }} role="tree" aria-label={`${c.name} tree`}>
        {v.getVirtualItems().map((vi) => {
          const { r, depth, hasKids } = items[vi.index]!;
          const isOpen = open.has(r.id);
          return (
            <ContextMenu key={r.id} items={[{ label: "Add sub-item", icon: Plus, onSelect: () => addChild(r.id) }, ...(parentOf.has(r.id) ? [{ label: "Move to top level", onSelect: () => reparent(r.id, null) }] : []), { type: "separator" as const }, ...recordMenu(r)]}>
              <div
                role="treeitem"
                aria-level={depth + 1}
                aria-expanded={hasKids ? isOpen : undefined}
                className="db-tree-row"
                style={{ transform: `translateY(${vi.start}px)`, height: vi.size, paddingLeft: 8 + depth * 20 }}
                draggable
                onDragStart={(e) => (e.stopPropagation(), (drag.current = r.id))}
                onDragOver={(e) => (e.preventDefault(), e.stopPropagation())}
                onDrop={(e) => {
                  e.stopPropagation();
                  if (drag.current) reparent(drag.current, r.id);
                  drag.current = null;
                }}
              >
                <button className="db-tree-toggle" aria-label={isOpen ? "Collapse" : "Expand"} disabled={!hasKids} onClick={() => setOpen((o) => {
                  const n = new Set(o);
                  if (n.has(r.id)) n.delete(r.id);
                  else n.add(r.id);
                  return n;
                })}>
                  {hasKids ? (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <Dot size={14} />}
                </button>
                <button className="db-tree-title" onClick={(e) => openRecord(r.id, { newTab: e.metaKey || e.ctrlKey })}>
                  <CellValue p={tp} r={r} res={res} />
                  {hasKids && <span className="faint tabular">{kids.get(r.id)!.length}</span>}
                </button>
                <span className="db-list-props">
                  {props.map((p) => (res.text(r, p) ? <span key={p.id} className="db-list-prop"><CellValue p={p} r={r} res={res} /></span> : null))}
                </span>
                <button className="db-tree-add" aria-label={`Add sub-item to ${toStr(res.text(r, tp)) || "Untitled"}`} onClick={() => addChild(r.id)}><Plus size={13} /></button>
              </div>
            </ContextMenu>
          );
        })}
      </div>
      <button className="db-add-row-btn db-list-add" onClick={() => addChild(null)}><Plus size={14} /> New</button>
    </div>
  );
}
