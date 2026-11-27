import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ChevronDown, Copy, Download, FileStack, MoreHorizontal, Pencil, Plus, Trash2, Upload, X,
} from "lucide-react";
import { Button, Dialog, DropdownMenu, IconButton } from "@/design/ui";
import {
  createRecord, deleteCollection, deleteRecords, duplicateRecords, importCsv, setPropertyOptions, setRecordValues, undo, updateCollection,
} from "@/data/store";
import { exportCsv, parseInput, PROPERTY_TYPES, valuesFromFilters, type Resolver } from "@/domain/database";
import type { Collection, Id, ViewDef } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { openRecord, OptionChip } from "./cells";
import { useQuery } from "./dbHooks";
import { ViewTabs, ViewTools } from "./ViewToolbar";
import { addRecordIn, TableView, type DbViewProps } from "./TableView";
import { BoardView, GalleryView, ListView } from "./CardViews";
import { CalendarDbView, TimelineView } from "./TimeViews";
import { ChartView, TreeView } from "./ChartTree";
import "./databases.css";

/** Last view opened per collection, for the session. */
const lastView = new Map<Id, Id>();

export function downloadText(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeFileName = (s: string) => (s.replace(/[\\/:*?"<>|]+/g, " ").trim() || "database").slice(0, 80);

export function pickCsv(onText: (text: string, name: string) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".csv,text/csv,.tsv,text/tab-separated-values";
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) return toast({ title: "That file is over 50 MB", tone: "danger" });
    void f.text().then((t) => onText(t, f.name.replace(/\.(csv|tsv)$/i, "")));
  };
  input.click();
}

function ViewBody(props: DbViewProps) {
  switch (props.view.type) {
    case "table": return <TableView {...props} />;
    case "board": return <BoardView {...props} />;
    case "list": return <ListView {...props} />;
    case "gallery": return <GalleryView {...props} />;
    case "calendar": return <CalendarDbView {...props} />;
    case "timeline": return <TimelineView {...props} />;
    case "chart": return <ChartView {...props} />;
    case "tree": return <TreeView {...props} />;
  }
}

function BulkBar({ c, ids, res, onClear }: { c: Collection; ids: Id[]; res: Resolver; onClear: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const editable = c.properties.filter((p) => !PROPERTY_TYPES[p.type].computed && p.type !== "file");
  const prop = editable.find((p) => p.id === editing);
  const apply = (value: unknown) => {
    if (!prop) return;
    setRecordValues(ids, prop.id, value, `Edit ${ids.length} records`);
    toast({ title: `Updated ${prop.name} on ${ids.length.toLocaleString()} records`, action: { label: "Undo", run: () => undo() } });
    setEditing(null);
    setText("");
  };
  return (
    <div className="db-bulk" role="toolbar" aria-label="Selected records">
      <span className="tabular"><strong>{ids.length.toLocaleString()}</strong> selected</span>
      <DropdownMenu
        trigger={<Button size="sm" variant="ghost"><Pencil strokeWidth={1.75} /> Edit property <ChevronDown strokeWidth={1.75} /></Button>}
        items={editable.map((p) => ({ label: p.name, onSelect: () => setEditing(p.id) }))}
      />
      <Button size="sm" variant="ghost" onClick={() => (duplicateRecords(ids), onClear())}><Copy strokeWidth={1.75} /> Duplicate</Button>
      <Button size="sm" variant="ghost" onClick={() => downloadText(`${safeFileName(c.name)} (selection).csv`, exportCsv(c, ids.map((id) => res.ctx.records.get(id)!).filter(Boolean), res))}><Download strokeWidth={1.75} /> Export</Button>
      <Button size="sm" variant="ghost" onClick={() => {
        deleteRecords(ids);
        toast({ title: `Deleted ${ids.length.toLocaleString()} record${ids.length === 1 ? "" : "s"}`, description: "They're in the trash.", action: { label: "Undo", run: () => undo() } });
        onClear();
      }}><Trash2 strokeWidth={1.75} /> Delete</Button>
      <IconButton icon={X} label="Clear selection" size="sm" onClick={onClear} />
      <Dialog
        open={!!prop}
        onOpenChange={(o) => !o && setEditing(null)}
        title={prop ? `Set ${prop.name} on ${ids.length.toLocaleString()} records` : ""}
        footer={prop && prop.type !== "select" && prop.type !== "status" && prop.type !== "checkbox" ? (
          <>
            <Button onClick={() => apply(null)}>Clear values</Button>
            <Button variant="primary" onClick={() => {
              const parsed = parseInput(prop, text, res.ctx);
              if (parsed?.options) setPropertyOptions(c.id, prop.id, parsed.options);
              apply(parsed?.value ?? null);
            }}>Apply</Button>
          </>
        ) : undefined}
      >
        <div className="dialog-body db-bulk-body">
          {prop && (prop.type === "select" || prop.type === "status") ? (
            <div className="db-bulk-options">
              {(prop.options ?? []).map((o) => <button key={o.id} className="menu-item" onClick={() => apply(o.id)}><OptionChip option={o} /></button>)}
              <button className="menu-item" onClick={() => apply(null)}>Clear</button>
            </div>
          ) : prop?.type === "checkbox" ? (
            <div className="db-bulk-options">
              <button className="menu-item" onClick={() => apply(true)}>Checked</button>
              <button className="menu-item" onClick={() => apply(false)}>Unchecked</button>
            </div>
          ) : prop ? (
            <>
              <input autoFocus className="input" value={text} aria-label="Value" placeholder={prop.type === "date" ? "YYYY-MM-DD" : prop.type === "multiSelect" || prop.type === "person" || prop.type === "relation" ? "Separate several with ;" : "Value"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), (e.currentTarget.closest(".dialog")?.querySelector(".btn-primary") as HTMLButtonElement | null)?.click())} />
              <p className="faint db-picker-note">This replaces the current value on every selected record. Undo reverts all of them.</p>
            </>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}

function TemplatesDialog({ c, open, onOpenChange }: { c: Collection; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Record templates">
      <div className="dialog-body db-templates">
        {!c.templates.length && <p className="faint">No templates yet. Open a record, fill in what every new one should start with, then choose “Save as template” from its ⋯ menu.</p>}
        {c.templates.map((t) => (
          <div key={t.id} className="db-template-row">
            <FileStack size={14} strokeWidth={1.75} className="faint" />
            <input className="db-option-name grow" defaultValue={t.name} aria-label="Template name" onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && updateCollection(c.id, (cc) => ({ templates: cc.templates.map((x) => (x.id === t.id ? { ...x, name: e.target.value.trim() } : x)) }), "Rename template")} />
            <span className="faint">{Object.keys(t.values).length} values{t.doc ? " · body" : ""}</span>
            <IconButton icon={Trash2} size="sm" label={`Delete template ${t.name}`} onClick={() => updateCollection(c.id, (cc) => ({ templates: cc.templates.filter((x) => x.id !== t.id) }), "Delete template")} />
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function EditDatabaseDialog({ c, open, onOpenChange }: { c: Collection; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState(c.name);
  const [desc, setDesc] = useState(c.description);
  useEffect(() => {
    if (open) (setName(c.name), setDesc(c.description));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Database details"
      footer={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" onClick={() => (updateCollection(c.id, { name: name.trim() || c.name, description: desc }, "Edit database"), onOpenChange(false))}>Save</Button></>}
    >
      <div className="dialog-body db-edit">
        <label className="db-field"><span className="faint">Name</span><input autoFocus className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="db-field"><span className="faint">Description</span><textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
      </div>
    </Dialog>
  );
}

/** Toolbar + active view. Used by the database page and by embedded views in pages. */
export function DatabaseSurface({ c, viewId, embedded, onViewChange, header }: {
  c: Collection;
  viewId?: Id;
  embedded?: boolean;
  onViewChange?: (id: Id) => void;
  header?: React.ReactNode;
}) {
  const [activeId, setActiveId] = useState<Id>(() => viewId ?? lastView.get(c.id) ?? c.views[0]!.id);
  useEffect(() => {
    if (viewId) setActiveId(viewId);
  }, [viewId]);
  const view: ViewDef = c.views.find((v) => v.id === activeId) ?? c.views[0]!;
  const [search, setSearch] = useState("");
  // Typing stays responsive; the filter catches up on the next idle frame.
  const deferredSearch = useDeferredValue(search);
  const q = useQuery(c, view, deferredSearch);
  const [selection, setSelection] = useState<Set<Id>>(() => new Set());
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Selection only keeps rows that still exist.
  const selectedIds = useMemo(() => {
    if (!selection.size) return [];
    const live = new Set(q.rows.map((r) => r.id));
    return [...selection].filter((id) => live.has(id));
  }, [selection, q.rows]);
  const select = (id: Id) => {
    setActiveId(id);
    lastView.set(c.id, id);
    setSelection(new Set());
    onViewChange?.(id);
  };
  const newRecord = (templateId?: Id | null) => {
    if (templateId) return openRecord(createRecord(c.id, valuesFromFilters(c, view), { templateId }).id);
    openRecord(addRecordIn(c, view).id);
  };
  const exportView = () => downloadText(`${safeFileName(c.name)} – ${safeFileName(view.name)}.csv`, exportCsv(c, q.rows, q.res));
  const importInto = () => pickCsv((text) => {
    try {
      const { count } = importCsv(text, { collectionId: c.id });
      toast({ title: `Imported ${count.toLocaleString()} rows into ${c.name}`, tone: "success", action: { label: "Undo", run: () => undo() } });
    } catch (e) {
      toast({ title: "Couldn't import that file", description: String((e as Error).message ?? e), tone: "danger" });
    }
  });
  const tableNew = view.type === "table";
  return (
    <div className="db-surface" data-embedded={embedded || undefined}>
      <div className="db-bar">
        {header}
        <ViewTabs c={c} active={view} onSelect={select} />
        <span className="grow" />
        <ViewTools c={c} view={view} search={search} onSearch={setSearch} />
        <span className="db-new">
          <Button size="sm" variant="primary" onClick={() => (tableNew ? window.dispatchEvent(new CustomEvent(`db:new:${c.id}:${view.id}`)) : newRecord())} aria-label="New record">
            <Plus strokeWidth={2} /> New
          </Button>
          {c.templates.length > 0 && (
            <DropdownMenu
              align="end"
              trigger={<button className="btn btn-primary btn-sm db-new-more" aria-label="New from template"><ChevronDown strokeWidth={2} /></button>}
              items={[{ type: "label", label: "Templates" }, ...c.templates.map((t) => ({ label: t.name, icon: FileStack, onSelect: () => newRecord(t.id) })), { type: "separator" }, { label: "Manage templates", onSelect: () => setTemplatesOpen(true) }]}
            />
          )}
        </span>
        <DropdownMenu
          align="end"
          trigger={<IconButton icon={MoreHorizontal} label="Database options" size="sm" tooltip={false} />}
          items={[
            ...(embedded ? [{ label: "Open as full page", onSelect: () => navigate({ kind: "database", id: c.id, viewId: view.id }) }, { type: "separator" as const }] : []),
            { label: "Edit name and description", icon: Pencil, onSelect: () => setEditOpen(true) },
            { label: "Record templates", icon: FileStack, onSelect: () => setTemplatesOpen(true) },
            { type: "separator" },
            { label: "Import CSV into this database", icon: Upload, onSelect: importInto },
            { label: `Export this view as CSV (${q.rows.length.toLocaleString()})`, icon: Download, onSelect: exportView },
            { type: "separator" },
            { label: "Delete database", icon: Trash2, danger: true, onSelect: () => setConfirmDelete(true) },
          ]}
        />
      </div>
      {(search || view.filters.length > 0) && (
        <div className="db-filter-note faint tabular">
          Showing {q.rows.length.toLocaleString()} of {q.total.toLocaleString()}
          {search && <> matching “{search}”</>}
        </div>
      )}
      {selectedIds.length > 0 && <BulkBar c={c} ids={selectedIds} res={q.res} onClear={() => setSelection(new Set())} />}
      <div className="db-body" data-view={view.type}>
        {q.total === 0 && (view.type === "list" || view.type === "gallery" || view.type === "chart") ? (
          <div className="db-view-empty">
            <p className="faint">No records yet.</p>
            <Button size="sm" variant="secondary" onClick={() => newRecord()}><Plus strokeWidth={1.75} /> New record</Button>
          </div>
        ) : (
          <ViewBody c={c} view={view} rows={q.rows} groups={q.groups} res={q.res} selection={new Set(selectedIds)} setSelection={setSelection} embedded={embedded} />
        )}
      </div>
      <TemplatesDialog c={c} open={templatesOpen} onOpenChange={setTemplatesOpen} />
      <EditDatabaseDialog c={c} open={editOpen} onOpenChange={setEditOpen} />
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${c.name}”?`}
        footer={<><Button onClick={() => setConfirmDelete(false)}>Cancel</Button><Button variant="danger" onClick={() => {
          deleteCollection(c.id);
          setConfirmDelete(false);
          toast({ title: `Moved “${c.name}” to the trash`, description: "Its records go with it and come back if you restore it." });
          if (!embedded) navigate({ kind: "databases" });
        }}>Move to trash</Button></>}
      >
        <div className="dialog-body muted">{q.total.toLocaleString()} record{q.total === 1 ? "" : "s"} move to the trash with it. Restore it from the trash to bring everything back.</div>
      </Dialog>
    </div>
  );
}

