import { useEffect, useMemo, useState } from "react";
import { Database, Plus, Trash2, Upload } from "lucide-react";
import { Button, ContextMenu, EmptyState, Kbd } from "@/design/ui";
import { collectionIndex, createCollection, deleteCollection, importCsv, undo, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import { navigate, openTab } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { pickCsv } from "./DatabaseSurface";
import { VIEW_ICON } from "./ViewToolbar";
import { STARTERS } from "./starters";
import "./databases.css";

export default function DatabasesList({ scrollKey }: { scrollKey: string }) {
  const collections = useData((s) => s.tables.collections);
  const cv = useData((s) => s.versions.collections);
  const rv = useData((s) => s.versions.dbRecords);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const { focused } = usePane();
  const list = useMemo(() => [...collections.values()].filter((c) => !c.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt), [collections, cv]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => collectionIndex(), [rv, cv]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => (e.preventDefault(), setCreating(true));
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused]);

  const create = () => {
    const c = createCollection({ name: name.trim() || "Untitled database" });
    setCreating(false);
    setName("");
    navigate({ kind: "database", id: c.id });
  };
  const importNew = () => pickCsv((text, fileName) => {
    try {
      const { collection, count } = importCsv(text, { name: fileName });
      toast({ title: `Imported ${count.toLocaleString()} rows`, description: `Types were detected from the data; change any column from its header.`, tone: "success", action: { label: "Undo", run: () => void undo() } });
      navigate({ kind: "database", id: collection.id });
    } catch (e) {
      toast({ title: "Couldn't import that file", description: String((e as Error).message ?? e), tone: "danger" });
    }
  });

  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={importNew}><Upload strokeWidth={1.75} /> Import CSV</Button>
            <Button size="sm" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} /> New database <Kbd keys="c" /></Button>
          </>
        }
      />
      <PaneBody scrollKey={scrollKey}>
        <div className="db-home">
          {creating && (
            <div className="db-create">
              <input
                autoFocus className="input" placeholder="Database name" value={name} aria-label="New database name"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") create();
                  if (e.key === "Escape") setCreating(false);
                }}
              />
              <Button size="sm" variant="primary" onClick={create}>Create</Button>
              <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          )}
          {list.length === 0 && !creating ? (
            <EmptyState
              icon={Database}
              title="No databases yet"
              actions={<><Button variant="secondary" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} /> New database</Button><Button variant="ghost" onClick={importNew}><Upload strokeWidth={1.75} /> Import CSV</Button></>}
            >
              Databases hold any kind of record with your own properties, linked to each other and to tasks, pages and projects.
            </EmptyState>
          ) : (
            <div className="db-home-list" role="list">
              {list.map((c) => {
                const n = counts.get(c.id)?.length ?? 0;
                return (
                  <ContextMenu key={c.id} items={[
                    { label: "Open in new tab", onSelect: () => openTab({ kind: "database", id: c.id }) },
                    { type: "separator" },
                    { label: "Move to trash", icon: Trash2, danger: true, onSelect: () => (deleteCollection(c.id), toast({ title: `Moved “${c.name}” to the trash`, action: { label: "Undo", run: () => void undo() } })) },
                  ]}>
                    <button role="listitem" className="db-home-row" onClick={(e) => navigate({ kind: "database", id: c.id }, { newTab: e.metaKey || e.ctrlKey })}>
                      <span className="db-home-icon" style={{ "--chip": c.color } as React.CSSProperties}><Database size={15} strokeWidth={1.75} /></span>
                      <span className="db-home-main">
                        <span className="db-home-name truncate">{c.name}</span>
                        <span className="faint truncate">{c.description || `${c.properties.length} properties`}</span>
                      </span>
                      <span className="db-home-views" aria-label="Views">
                        {c.views.slice(0, 4).map((v) => {
                          const I = VIEW_ICON[v.type];
                          return <I key={v.id} size={13} strokeWidth={1.75} aria-label={v.name} />;
                        })}
                      </span>
                      <span className="faint tabular db-home-count">{n.toLocaleString()} record{n === 1 ? "" : "s"}</span>
                      <span className="faint tabular db-home-time">{formatRelativeTime(c.updatedAt)}</span>
                    </button>
                  </ContextMenu>
                );
              })}
            </div>
          )}
          <section className="db-starters" aria-label="Start from a template">
            <h2 className="db-section-title">Start from a template</h2>
            <div className="db-starter-grid">
              {STARTERS.map((s) => (
                <button key={s.id} className="db-starter" onClick={() => {
                  const c = createCollection(s.build(), { label: `Create ${s.name}` });
                  navigate({ kind: "database", id: c.id });
                }}>
                  <span className="db-starter-name">{s.name}</span>
                  <span className="faint">{s.description}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </PaneBody>
    </>
  );
}
