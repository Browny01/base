import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, Copy, ImageOff, Maximize2, Plus, Trash2 } from "lucide-react";
import { ContextMenu } from "@/design/ui";
import { attachmentUrl, deleteRecords, duplicateRecords, getRecord, moveRecord, setRecordValues, updateView } from "@/data/store";
import { NONE_GROUP, PROPERTY_TYPES, rowColor, titleProp, type GroupDef, type Resolver } from "@/domain/database";
import type { Collection, DbRecord, Id, PropertyDef, ViewDef } from "@/domain/types";
import { CellValue, openRecord, type StoredFile } from "./cells";
import { addRecordIn, type DbViewProps } from "./TableView";

const PAGE = 50;

export function recordMenu(r: DbRecord) {
  return [
    { label: "Open", icon: Maximize2, onSelect: () => openRecord(r.id) },
    { label: "Open in new tab", icon: Maximize2, onSelect: () => openRecord(r.id, { newTab: true }) },
    { label: "Duplicate", icon: Copy, onSelect: () => void duplicateRecords([r.id]) },
    { type: "separator" as const },
    { label: "Delete", icon: Trash2, danger: true, onSelect: () => deleteRecords([r.id]) },
  ];
}

function visibleProps(c: Collection, view: ViewDef): PropertyDef[] {
  const tp = titleProp(c);
  return view.visible.map((id) => c.properties.find((p) => p.id === id)).filter((p): p is PropertyDef => !!p && p.id !== tp.id);
}

/** Card body shared by board and gallery: title plus non-empty visible properties. */
const CardBody = memo(function CardBody({ c, r, props, res }: { c: Collection; r: DbRecord; props: PropertyDef[]; res: Resolver }) {
  const tp = titleProp(c);
  return (
    <>
      <span className="db-card-title"><CellValue p={tp} r={r} res={res} wrap /></span>
      {props.map((p) => {
        if (p.type !== "checkbox" && res.text(r, p) === "" && !res.error(r, p)) return null;
        return (
          <span key={p.id} className="db-card-prop" title={p.name}>
            {p.type === "checkbox" && <span className="faint db-card-prop-name">{p.name}</span>}
            <CellValue p={p} r={r} res={res} />
          </span>
        );
      })}
    </>
  );
});

// ---- Board ------------------------------------------------------------------------

export function BoardView({ c, view, groups, res }: DbViewProps) {
  const gp = view.groupBy ? c.properties.find((p) => p.id === view.groupBy) : undefined;
  const props = useMemo(() => visibleProps(c, view), [c, view]);
  const drag = useRef<{ id: Id; from: string } | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const [limits, setLimits] = useState<Record<string, number>>({});
  if (!gp || !groups) {
    return <div className="db-view-empty faint">Choose a property to group the board by: use Group in the toolbar. Status and select properties work best.</div>;
  }
  const manual = !view.sorts.length;
  const drop = (g: GroupDef & { rows: DbRecord[] }, beforeId: Id | null) => {
    const d = drag.current;
    drag.current = null;
    setOverCol(null);
    if (!d) return;
    const r = getRecord("dbRecords", d.id);
    if (!r) return;
    if (d.from !== g.key && !PROPERTY_TYPES[gp.type].computed) {
      let value = g.value;
      if (gp.type === "multiSelect" || gp.type === "person" || gp.type === "relation") {
        const cur = Array.isArray(r.values[gp.id]) ? (r.values[gp.id] as string[]) : [];
        const kept = cur.filter((x) => x !== d.from);
        value = g.key === NONE_GROUP ? kept : [...new Set([...kept, ...(g.value as string[])])];
      }
      if (value !== undefined) setRecordValues([d.id], gp.id, value, `Move to ${g.label}`);
    }
    if (manual) {
      const list = g.rows.filter((x) => x.id !== d.id);
      const i = beforeId ? list.findIndex((x) => x.id === beforeId) : list.length;
      if (i >= 0 && (beforeId || d.from !== g.key)) moveRecord(d.id, list[i - 1], list[i]);
    }
  };
  return (
    <div className="db-board" role="list" aria-label={`${c.name} board`}>
      {groups.map((g) => {
        const limit = limits[g.key] ?? PAGE;
        return (
          <section
            key={g.key}
            className="db-board-col"
            data-over={overCol === g.key || undefined}
            aria-label={g.label}
            onDragOver={(e) => (e.preventDefault(), overCol !== g.key && setOverCol(g.key))}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOverCol(null)}
            onDrop={(e) => (e.preventDefault(), drop(g, null))}
          >
            <header className="db-board-head">
              {g.color ? <span className="db-chip" style={{ "--chip": g.color } as React.CSSProperties}>{g.label}</span> : <span className="db-group-label">{g.label}</span>}
              <span className="faint tabular">{g.rows.length.toLocaleString()}</span>
              <button className="db-board-add" aria-label={`Add to ${g.label}`} onClick={() => openRecord(addRecordIn(c, view, g).id)}><Plus size={14} /></button>
            </header>
            <div className="db-board-cards">
              {g.rows.slice(0, limit).map((r) => {
                const color = view.formats.length ? rowColor(view, c, res, r) : undefined;
                return (
                  <ContextMenu key={r.id} items={recordMenu(r)}>
                    <button
                      className="db-card"
                      role="listitem"
                      draggable
                      data-color={color ? true : undefined}
                      style={color ? ({ "--row-tint": color } as React.CSSProperties) : undefined}
                      onDragStart={(e) => {
                        drag.current = { id: r.id, from: g.key };
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", r.id);
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => (e.preventDefault(), e.stopPropagation(), drop(g, r.id))}
                      onClick={(e) => openRecord(r.id, { newTab: e.metaKey || e.ctrlKey })}
                    >
                      <CardBody c={c} r={r} props={props} res={res} />
                    </button>
                  </ContextMenu>
                );
              })}
              {g.rows.length > limit && <button className="btn btn-ghost btn-sm" onClick={() => setLimits({ ...limits, [g.key]: limit + PAGE * 2 })}>Show {Math.min(PAGE * 2, g.rows.length - limit)} more</button>}
              <button className="db-board-new" onClick={() => openRecord(addRecordIn(c, view, g).id)}><Plus size={13} /> New</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---- List -----------------------------------------------------------------------------

type ListItem = { kind: "row"; r: DbRecord } | { kind: "group"; g: GroupDef & { rows: DbRecord[] }; collapsed: boolean };

export function ListView({ c, view, rows, groups, res, embedded }: DbViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const props = useMemo(() => visibleProps(c, view), [c, view]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(view.collapsed ?? []));
  const items: ListItem[] = useMemo(() => {
    if (!groups) return rows.map((r) => ({ kind: "row" as const, r }));
    return groups.flatMap((g) => [{ kind: "group" as const, g, collapsed: collapsed.has(g.key) }, ...(collapsed.has(g.key) ? [] : g.rows.map((r) => ({ kind: "row" as const, r })))]);
  }, [rows, groups, collapsed]);
  const v = useVirtualizer({ count: items.length, getScrollElement: () => ref.current, estimateSize: (i) => (items[i]!.kind === "group" ? 38 : 40), overscan: 10 });
  const toggle = (key: string) => {
    const next = new Set(collapsed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setCollapsed(next);
    updateView(c.id, view.id, { collapsed: [...next] }, "Collapse group");
  };
  return (
    <div ref={ref} className="db-list-scroll" data-embedded={embedded || undefined}>
      <div className="vrows" style={{ height: v.getTotalSize() }} role="list" aria-label={`${c.name} list`}>
        {v.getVirtualItems().map((vi) => {
          const it = items[vi.index]!;
          const style = { transform: `translateY(${vi.start}px)`, height: vi.size };
          if (it.kind === "group") {
            return (
              <div key={`g:${it.g.key}`} className="db-group-row" style={style}>
                <button className="db-group-toggle" aria-expanded={!it.collapsed} onClick={() => toggle(it.g.key)}>
                  {it.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  {it.g.color ? <span className="db-chip" style={{ "--chip": it.g.color } as React.CSSProperties}>{it.g.label}</span> : <span className="db-group-label">{it.g.label}</span>}
                  <span className="faint tabular">{it.g.rows.length.toLocaleString()}</span>
                </button>
              </div>
            );
          }
          const r = it.r;
          const color = view.formats.length ? rowColor(view, c, res, r) : undefined;
          return (
            <ContextMenu key={`r:${r.id}:${vi.index}`} items={recordMenu(r)}>
              <button
                role="listitem"
                className="db-list-row"
                data-color={color ? true : undefined}
                style={{ ...style, ...(color ? { "--row-tint": color } : {}) } as React.CSSProperties}
                onClick={(e) => openRecord(r.id, { newTab: e.metaKey || e.ctrlKey })}
              >
                <span className="db-list-title"><CellValue p={titleProp(c)} r={r} res={res} /></span>
                <span className="db-list-props">
                  {props.map((p) => (res.text(r, p) || p.type === "checkbox" ? <span key={p.id} className="db-list-prop" title={p.name}><CellValue p={p} r={r} res={res} /></span> : null))}
                </span>
              </button>
            </ContextMenu>
          );
        })}
      </div>
      <button className="db-add-row-btn db-list-add" onClick={() => openRecord(addRecordIn(c, view).id)}><Plus size={14} /> New</button>
    </div>
  );
}

// ---- Gallery ----------------------------------------------------------------------------

function Cover({ files }: { files: StoredFile[] }) {
  const img = files.find((f) => f.type.startsWith("image/"));
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (img) void attachmentUrl(img.id).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [img?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!img) return <span className="db-cover db-cover-empty"><ImageOff size={18} strokeWidth={1.5} /></span>;
  return <span className="db-cover">{url && <img src={url} alt="" draggable={false} />}</span>;
}

export function GalleryView({ c, view, rows, res }: DbViewProps) {
  const props = useMemo(() => visibleProps(c, view), [c, view]);
  const [limit, setLimit] = useState(PAGE * 2);
  const cover = view.coverPropId ? c.properties.find((p) => p.id === view.coverPropId) : undefined;
  return (
    <div className="db-gallery-wrap">
      <div className="db-gallery" role="list" aria-label={`${c.name} gallery`}>
        {rows.slice(0, limit).map((r) => {
          const color = view.formats.length ? rowColor(view, c, res, r) : undefined;
          return (
            <ContextMenu key={r.id} items={recordMenu(r)}>
              <button
                role="listitem"
                className="db-card db-gallery-card"
                data-color={color ? true : undefined}
                style={color ? ({ "--row-tint": color } as React.CSSProperties) : undefined}
                onClick={(e) => openRecord(r.id, { newTab: e.metaKey || e.ctrlKey })}
              >
                {cover && <Cover files={Array.isArray(r.values[cover.id]) ? (r.values[cover.id] as StoredFile[]) : []} />}
                <span className="db-gallery-body"><CardBody c={c} r={r} props={props} res={res} /></span>
              </button>
            </ContextMenu>
          );
        })}
        <button className="db-card db-gallery-new" onClick={() => openRecord(addRecordIn(c, view).id)}><Plus size={16} /> New</button>
      </div>
      {rows.length > limit && <button className="btn btn-ghost btn-sm db-more" onClick={() => setLimit(limit + PAGE * 4)}>Show more ({(rows.length - limit).toLocaleString()} left)</button>}
    </div>
  );
}
