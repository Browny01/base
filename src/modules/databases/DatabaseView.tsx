import { useEffect } from "react";
import { Database, RotateCcw } from "lucide-react";
import { Button, EmptyState } from "@/design/ui";
import { restoreFromTrash } from "@/data/store";
import { navigate } from "@/state/ui";
import { PaneHeader, usePane } from "@/app/shell/Pane";
import { useCollection } from "./dbHooks";
import { DatabaseSurface } from "./DatabaseSurface";
import "./databases.css";

export default function DatabaseView({ id, viewId }: { id: string; viewId?: string; scrollKey: string }) {
  const c = useCollection(id);
  const { focused } = usePane();
  useEffect(() => {
    if (!focused || !c) return;
    // C / ⌘N adds a record to the visible view.
    const onNew = (e: Event) => {
      e.preventDefault();
      (document.querySelector('.pane[data-focused="true"] .db-new .btn-primary') as HTMLButtonElement | null)?.click();
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused, c]);
  if (!c || c.deletedAt) {
    return (
      <>
        <PaneHeader title={c?.name ?? "Not found"} />
        <div className="pane-body">
          <EmptyState
            icon={Database}
            title={c ? "This database is in the trash" : "Database not found"}
            actions={c ? <Button variant="secondary" onClick={() => restoreFromTrash("collections", c.id)}><RotateCcw strokeWidth={1.75} /> Restore</Button> : <Button variant="secondary" onClick={() => navigate({ kind: "databases" })}>All databases</Button>}
          >
            {c ? "Restoring brings back its records, views and templates." : "It may belong to another workspace or was permanently deleted."}
          </EmptyState>
        </div>
      </>
    );
  }
  return (
    <>
      <PaneHeader />
      <div className="pane-body db-page">
        <header className="db-page-head">
          <h1 className="db-page-title">{c.name}</h1>
          {c.description && <p className="db-page-desc muted">{c.description}</p>}
        </header>
        <DatabaseSurface key={c.id} c={c} viewId={viewId} />
      </div>
    </>
  );
}
