import { useMemo, useState } from "react";
import { CircleCheck, FileText, RotateCcw, Trash2 } from "lucide-react";
import { Button, Dialog, EmptyState, IconButton } from "@/design/ui";
import { purge, restoreFromTrash, trashItems, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { pageTitle } from "@/app/routeMeta";

type Item = { table: "pages" | "tasks"; id: string; title: string; deletedAt: number };

/** Soft-deleted pages and tasks. Restore is instant; permanent deletion asks first. */
export default function TrashView({ scrollKey }: { scrollKey: string }) {
  const pv = useData((s) => s.versions.pages);
  const tv = useData((s) => s.versions.tasks);
  const pages = useData((s) => s.tables.pages);
  const [confirm, setConfirm] = useState<Item[] | null>(null);

  const items = useMemo(() => {
    const { pages: ps, tasks } = trashItems();
    // A deleted subpage shown alongside its deleted parent is noise: list only the top of each deleted subtree.
    const deleted = new Set(ps.map((p) => p.id));
    const out: Item[] = [
      ...ps.filter((p) => !p.parentId || !deleted.has(p.parentId)).map((p) => ({ table: "pages" as const, id: p.id, title: pageTitle(p.title), deletedAt: p.deletedAt! })),
      ...tasks.map((t) => ({ table: "tasks" as const, id: t.id, title: t.title, deletedAt: t.deletedAt! })),
    ];
    return out.sort((a, b) => b.deletedAt - a.deletedAt);
  }, [pv, tv, pages]); // eslint-disable-line react-hooks/exhaustive-deps

  const purgeWithSubtree = (list: Item[]) => {
    const all: Array<{ table: "pages" | "tasks"; id: string }> = [];
    const { pages: deletedPages } = trashItems();
    for (const it of list) {
      all.push(it);
      if (it.table === "pages") {
        // Subpages deleted together with this page go with it.
        const stack = [it.id];
        while (stack.length) {
          const parent = stack.pop()!;
          for (const p of deletedPages) if (p.parentId === parent) (all.push({ table: "pages", id: p.id }), stack.push(p.id));
        }
      }
    }
    purge(all);
    toast({ title: `Permanently deleted ${list.length} item${list.length === 1 ? "" : "s"}` });
  };

  return (
    <>
      <PaneHeader
        actions={
          items.length ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirm(items)}>
              <Trash2 strokeWidth={1.75} /> Empty trash
            </Button>
          ) : undefined
        }
      />
      <PaneBody scrollKey={scrollKey}>
        {!items.length ? (
          <EmptyState icon={Trash2} title="Trash is empty">
            Deleted pages and tasks stay here until you delete them permanently.
          </EmptyState>
        ) : (
          <div className="trash-list">
            <p className="trash-note muted">Items stay in the trash until you delete them permanently. Restoring a page brings back its subpages.</p>
            {items.map((it) => (
              <div key={it.id} className="trash-row">
                {it.table === "pages" ? <FileText strokeWidth={1.75} /> : <CircleCheck strokeWidth={1.75} />}
                <span className="truncate grow">{it.title || "Untitled"}</span>
                <span className="faint trash-time">{formatRelativeTime(it.deletedAt)}</span>
                <Button size="sm" onClick={() => (restoreFromTrash(it.table, it.id), toast({ title: `Restored “${it.title || "Untitled"}”` }))}>
                  <RotateCcw strokeWidth={1.75} /> Restore
                </Button>
                <IconButton icon={Trash2} size="sm" label="Delete permanently" onClick={() => setConfirm([it])} />
              </div>
            ))}
          </div>
        )}
      </PaneBody>
      <Dialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm && confirm.length > 1 ? `Delete ${confirm.length} items permanently?` : "Delete permanently?"}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => { if (confirm) purgeWithSubtree(confirm); setConfirm(null); }}>Delete permanently</Button>
          </>
        }
      >
        <div className="dialog-body muted" style={{ fontSize: "var(--text-sm)" }}>
          This can't be undone. Links pointing to {confirm && confirm.length > 1 ? "these items" : "this item"} will show as missing. Automatic backups taken earlier still contain {confirm && confirm.length > 1 ? "them" : "it"}.
        </div>
      </Dialog>
    </>
  );
}
