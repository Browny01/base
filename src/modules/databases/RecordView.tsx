import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Columns2, Copy, EyeOff, FileStack, FileX, MoreHorizontal, MoveDown, MoveUp, PenLine, RotateCcw, Trash2 } from "lucide-react";
import { Button, ContextMenu, Dialog, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import {
  deleteRecords, duplicateRecords, ensureRecordPage, restoreFromTrash, saveRecordAsTemplate, setRecordValue, updateCollection, useData,
} from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import { recordTitle, titleProp } from "@/domain/database";
import type { Collection, DbRecord, Id, PropertyDef } from "@/domain/types";
import { navigate, toggleSplit, useUi } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { BlockEditor, type BlockEditorHandle } from "../pages/editor/BlockEditor";
import { EditableCell } from "./cells";
import { useResolver } from "./dbHooks";
import { AddPropertyButton, PropIcon, PropertyPopover } from "./PropertyMenu";
import "./databases.css";

export default function RecordView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const r = useData((s) => s.tables.dbRecords.get(id));
  const c = useData((s) => (r ? s.tables.collections.get(r.collectionId) : undefined));
  if (!r || !c) {
    return (
      <>
        <PaneHeader title="Not found" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={FileX} title="Record not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "databases" })}>All databases</Button>}>
            It may belong to another workspace or was permanently deleted.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  if (r.deletedAt || c.deletedAt) {
    return (
      <>
        <PaneHeader />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState
            icon={Trash2}
            title={c.deletedAt ? `“${c.name}” is in the trash` : "This record is in the trash"}
            actions={<Button variant="secondary" onClick={() => restoreFromTrash(c.deletedAt ? "collections" : "dbRecords", c.deletedAt ? c.id : r.id)}><RotateCcw strokeWidth={1.75} /> Restore</Button>}
          >
            Deleted {formatRelativeTime((c.deletedAt ?? r.deletedAt)!)}.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  return <RecordPage key={id} r={r} c={c} scrollKey={scrollKey} />;
}

function autosize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
}

function orderedProps(c: Collection): PropertyDef[] {
  const tp = titleProp(c);
  const rest = c.properties.filter((p) => p.id !== tp.id);
  const pos = new Map(c.layout.order.map((id, i) => [id, i]));
  return [...rest].sort((a, b) => (pos.get(a.id) ?? 1e6 + rest.indexOf(a)) - (pos.get(b.id) ?? 1e6 + rest.indexOf(b)));
}

function RecordPage({ r, c, scrollKey }: { r: DbRecord; c: Collection; scrollKey: string }) {
  const res = useResolver();
  const tp = titleProp(c);
  const [title, setTitle] = useState(recordTitle(c, r));
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<string | null>(null);
  const editor = useRef<BlockEditorHandle | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const page = useData((s) => (r.pageId ? s.tables.pages.get(r.pageId) : undefined));

  const flushTitle = () => {
    if (pending.current === null) return;
    setRecordValue(r.id, tp.id, pending.current, "Rename record");
    pending.current = null;
  };
  useEffect(() => () => flushTitle(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const stored = recordTitle(c, r);
  useEffect(() => {
    if (pending.current === null && document.activeElement !== titleRef.current) setTitle(stored);
  }, [stored]);
  useLayoutEffect(() => autosize(titleRef.current), [title]);
  useEffect(() => {
    if (!stored) titleRef.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const props = useMemo(() => orderedProps(c), [c]);
  const hidden = new Set(c.layout.hidden);
  const shown = props.filter((p) => !hidden.has(p.id));
  const tucked = props.filter((p) => hidden.has(p.id));

  const setLayout = (order: Id[], hiddenIds: Id[], label: string) => updateCollection(c.id, { layout: { order, hidden: hiddenIds } }, label);
  const move = (p: PropertyDef, d: -1 | 1) => {
    const order = props.map((x) => x.id);
    const i = order.indexOf(p.id);
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j]!, order[i]!];
    setLayout(order, c.layout.hidden, "Reorder record properties");
  };
  const toggleHidden = (p: PropertyDef) => setLayout(props.map((x) => x.id), hidden.has(p.id) ? c.layout.hidden.filter((x) => x !== p.id) : [...c.layout.hidden, p.id], hidden.has(p.id) ? "Show property" : "Hide property");

  const startBody = () => {
    const pg = ensureRecordPage(r.id);
    if (pg) requestAnimationFrame(() => editor.current?.focusStart());
  };

  const row = (p: PropertyDef) => (
    <div key={p.id} className="db-record-prop">
      <ContextMenu items={[
        { label: hidden.has(p.id) ? "Show on record page" : "Hide on record page", icon: EyeOff, onSelect: () => toggleHidden(p) },
        { label: "Move up", icon: MoveUp, onSelect: () => move(p, -1) },
        { label: "Move down", icon: MoveDown, onSelect: () => move(p, 1) },
      ]}>
        <span className="db-record-label-wrap">
          <PropertyPopover c={c} p={p} res={res}>
            <button className="db-record-label"><PropIcon type={p.type} /> <span className="truncate">{p.name}</span></button>
          </PropertyPopover>
        </span>
      </ContextMenu>
      <EditableCell c={c} p={p} r={r} res={res} wrap className="db-record-value" placeholder={<span className="faint">Empty</span>} />
    </div>
  );

  return (
    <>
      <PaneHeader
        title={title.trim() || "Untitled"}
        actions={
          <DropdownMenu
            align="end"
            trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
            items={[
              { label: `Open ${c.name}`, onSelect: () => navigate({ kind: "database", id: c.id }) },
              { label: "Open in split view", icon: Columns2, onSelect: () => {
                if (!useUi.getState().panes.secondary) toggleSplit();
                navigate({ kind: "record", id: r.id }, { pane: "secondary" });
              } },
              { label: "Duplicate", icon: Copy, onSelect: () => navigate({ kind: "record", id: duplicateRecords([r.id])[0]!.id }) },
              { label: "Save as template", icon: FileStack, onSelect: () => (setTemplateName(title || "Template"), setTemplateOpen(true)) },
              { type: "separator" },
              { label: "Delete record", icon: Trash2, danger: true, onSelect: () => {
                deleteRecords([r.id]);
                toast({ title: "Record moved to the trash" });
                navigate({ kind: "database", id: c.id });
              } },
            ]}
          />
        }
      />
      <PaneBody scrollKey={scrollKey} className="doc-scroll">
        <article className="doc db-record">
          <textarea
            ref={titleRef}
            className="doc-title"
            rows={1}
            placeholder="Untitled"
            value={title}
            aria-label="Record title"
            onChange={(e) => {
              const v = e.target.value.replace(/\n/g, "");
              setTitle(v);
              pending.current = v;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                flushTitle();
                titleRef.current?.blur();
              }
            }}
            onBlur={flushTitle}
          />
          <div className="doc-meta faint">
            <span>In <button className="db-link-btn" onClick={() => navigate({ kind: "database", id: c.id })}>{c.name}</button> · Created {formatRelativeTime(r.createdAt)} · Edited {formatRelativeTime(r.updatedAt)}</span>
          </div>
          <section className="db-record-props" aria-label="Properties">
            {shown.map(row)}
            {tucked.length > 0 && (
              <button className="db-record-more" aria-expanded={showHidden} onClick={() => setShowHidden((s) => !s)}>
                {showHidden ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {tucked.length} hidden propert{tucked.length === 1 ? "y" : "ies"}
              </button>
            )}
            {showHidden && tucked.map(row)}
            <AddPropertyButton c={c} label="Add a property" viewId="none" />
          </section>
          <div className="db-record-body">
            {page ? (
              <BlockEditor pageId={page.id} onReady={(h) => (editor.current = h)} onArrowUpAtStart={() => titleRef.current?.focus()} />
            ) : (
              <button className="db-record-start faint" onClick={startBody}><PenLine size={14} strokeWidth={1.75} /> Write notes, link pages with [[ or type / for blocks</button>
            )}
          </div>
        </article>
      </PaneBody>
      <Dialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        title="Save as template"
        footer={<><Button onClick={() => setTemplateOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => {
          saveRecordAsTemplate(r.id, templateName);
          setTemplateOpen(false);
          toast({ title: `Template “${templateName.trim() || "Template"}” saved`, description: `Use it from the New button in ${c.name}.`, tone: "success" });
        }}>Save template</Button></>}
      >
        <div className="dialog-body db-edit">
          <label className="db-field"><span className="faint">Template name</span><input autoFocus className="input" value={templateName} onChange={(e) => setTemplateName(e.target.value)} /></label>
          <p className="faint db-picker-note">New records from this template start with this record's property values and body. Two-way links aren't copied.</p>
        </div>
      </Dialog>
    </>
  );
}
