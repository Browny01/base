import { useMemo, useRef, useState } from "react";
import { orphanIds } from "@/domain/graph";
import { useVirtualizer } from "@tanstack/react-virtual";
import { FilePlus, FileText } from "lucide-react";
import { Button, ContextMenu, EmptyState, Kbd } from "@/design/ui";
import { useData, patchRecord } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import { navigate, openTab } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { pageTitle } from "@/app/routeMeta";
import { newPage } from "@/app/actions";
import { deletePage } from "@/app/shell/Sidebar";

export default function PagesListView({ scrollKey }: { scrollKey: string }) {
  const tables = useData((s) => s.tables);
  const version = useData((s) => s.versions.pages);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<"all" | "daily" | "templates" | "orphans">("all");
  const rv = useData((s) => s.versions.relations);
  const pages = useMemo(
    () => {
      const live = [...tables.pages.values()].filter((p) => !p.deletedAt && !p.private && !p.recordId);
      const orphans = filter === "orphans" ? orphanIds(live, tables.relations.values()) : null;
      return live
        .filter((p) => (filter === "daily" ? !!p.dailyDate : filter === "templates" ? !!p.isTemplate : filter === "orphans" ? orphans!.has(p.id) : true))
        .sort((a, b) => (filter === "daily" ? (b.dailyDate ?? "").localeCompare(a.dailyDate ?? "") : b.updatedAt - a.updatedAt));
    },
    // Version signals changes to the in-place map.
    [tables, version, rv, filter], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const parentTitle = (id: string | null) => (id ? pageTitle(tables.pages.get(id)?.title) : null);
  const v = useVirtualizer({
    count: pages.length,
    getScrollElement: () => bodyRef.current,
    estimateSize: () => 36,
    overscan: 12,
    paddingStart: 6,
    paddingEnd: 48,
    getItemKey: (i) => pages[i]!.id,
  });
  return (
    <>
      <PaneHeader
        actions={
          <Button size="sm" onClick={() => newPage()}>
            <FilePlus strokeWidth={1.75} /> New page <Kbd keys="c" />
          </Button>
        }
      />
      <div className="view-toolbar" role="tablist" aria-label="Page filters">
        {(["all", "daily", "templates", "orphans"] as const).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className="view-tab" onClick={() => setFilter(f)}>
            {f === "all" ? "All" : f === "daily" ? "Daily notes" : f === "templates" ? "Templates" : "Orphans"}
          </button>
        ))}
        <span className="view-count tabular">{pages.length.toLocaleString()} {filter === "orphans" ? "unlinked pages" : "pages"}</span>
      </div>
      <PaneBody scrollKey={scrollKey} bodyRef={bodyRef}>
        {pages.length === 0 ? (
          <EmptyState icon={FileText} title="No pages yet" actions={<Button variant="secondary" onClick={() => newPage()}><FilePlus strokeWidth={1.75} /> New page</Button>}>
            Pages hold notes, plans and documents. Nest them to build your own structure.
          </EmptyState>
        ) : (
          <div className="vrows" role="list" style={{ height: v.getTotalSize() }}>
            {v.getVirtualItems().map((vi) => {
              const p = pages[vi.index]!;
              const parent = parentTitle(p.parentId);
              return (
                <ContextMenu
                  key={vi.key}
                  items={[
                    { label: "Open in new tab", onSelect: () => openTab({ kind: "page", id: p.id }) },
                    { label: p.pinned ? "Unpin" : "Pin to sidebar", onSelect: () => patchRecord("pages", p.id, { pinned: !p.pinned }, "Toggle pin") },
                    { type: "separator" },
                    { label: "Delete", danger: true, onSelect: () => deletePage(p.id) },
                  ]}
                >
                  <button
                    role="listitem"
                    className="page-row"
                    style={{ transform: `translateY(${vi.start}px)`, height: vi.size }}
                    onClick={(e) => navigate({ kind: "page", id: p.id }, { newTab: e.metaKey || e.ctrlKey })}
                  >
                    <FileText strokeWidth={1.75} />
                    <span className="truncate">{pageTitle(p.title)}</span>
                    {parent && <span className="faint truncate page-parent">in {parent}</span>}
                    <span className="faint tabular page-time">{formatRelativeTime(p.updatedAt)}</span>
                  </button>
                </ContextMenu>
              );
            })}
          </div>
        )}
      </PaneBody>
    </>
  );
}
