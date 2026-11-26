import { useMemo } from "react";
import { FileText, X } from "lucide-react";
import { IconButton } from "@/design/ui";
import { useUi, toggleInspector, currentRoute } from "@/state/ui";
import { backlinksOf, unlinkedMentionsOf, useData } from "@/data/store";
import { docHeadings, wordCount } from "@/domain/doc";
import { navigate } from "@/state/ui";
import { ActivityList } from "./ActivityList";
import { lazy, Suspense } from "react";

// Graph rendering (d3-force) loads only when a page's inspector opens.
const AliasesEditor = lazy(() => import("@/modules/pages/PageExtras").then((m) => ({ default: m.AliasesEditor })));
const LocalGraph = lazy(() => import("@/modules/pages/PageExtras").then((m) => ({ default: m.LocalGraph })));
import { TaskDetails } from "@/modules/tasks/TaskDetails";
import { formatRelativeTime } from "@/domain/dates";
import { isTaskOpen } from "@/domain/types";
import { pageTitle } from "../routeMeta";

function PageInfo({ id }: { id: string }) {
  const page = useData((s) => s.tables.pages.get(id));
  const rv = useData((s) => s.versions.relations);
  const pv = useData((s) => s.versions.pages);
  const backlinks = useMemo(() => (page ? backlinksOf(id) : []), [id, rv, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const mentions = useMemo(() => (page ? unlinkedMentionsOf(id, page.title) : []), [id, page?.title, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const headings = useMemo(() => docHeadings(page?.doc), [page?.doc]);
  if (!page) return null;
  const words = wordCount(page.content);
  const open = (e: React.MouseEvent, pid: string) => navigate({ kind: "page", id: pid }, { newTab: e.metaKey || e.ctrlKey });
  return (
    <>
      <div className="inspector-section">
        <div className="inspector-title selectable">{pageTitle(page.title)}</div>
        <div className="prop-row"><span>Created</span><span>{formatRelativeTime(page.createdAt)}</span></div>
        <div className="prop-row"><span>Updated</span><span>{formatRelativeTime(page.updatedAt)}</span></div>
        <div className="prop-row"><span>Words</span><span className="tabular">{words.toLocaleString()} · {Math.max(1, Math.round(words / 230))} min read</span></div>
      </div>
      {headings.length > 0 && (
        <div className="inspector-section">
          <div className="inspector-label">Outline</div>
          <nav className="outline" aria-label="Outline">
            {headings.map((h) => (
              <button
                key={h.index}
                className="outline-item truncate"
                style={{ paddingLeft: 6 + (h.level - 1) * 12 }}
                onClick={() => window.dispatchEvent(new CustomEvent("base:scroll-heading", { detail: { pageId: id, index: h.index } }))}
              >
                {h.text}
              </button>
            ))}
          </nav>
        </div>
      )}
      <div className="inspector-section">
        <div className="inspector-label">Backlinks <span className="faint tabular">{backlinks.length || ""}</span></div>
        {backlinks.length ? (
          backlinks.map((p) => (
            <button key={p.id} className="link-row" onClick={(e) => open(e, p.id)}>
              <FileText size={14} strokeWidth={1.75} />
              <span className="truncate">{pageTitle(p.title)}</span>
            </button>
          ))
        ) : (
          <div className="faint" style={{ fontSize: "var(--text-xs)" }}>No pages link here yet. Type [[ in any page to link to this one.</div>
        )}
      </div>
      {mentions.length > 0 && (
        <div className="inspector-section">
          <div className="inspector-label">Unlinked mentions <span className="faint tabular">{mentions.length}</span></div>
          {mentions.map((p) => (
            <button key={p.id} className="link-row" onClick={(e) => open(e, p.id)}>
              <FileText size={14} strokeWidth={1.75} />
              <span className="truncate">{pageTitle(p.title)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="inspector-section">
        <div className="inspector-label">Aliases</div>
        <Suspense fallback={null}><AliasesEditor pageId={id} /></Suspense>
      </div>
      <div className="inspector-section">
        <div className="inspector-label">Local graph</div>
        <Suspense fallback={null}><LocalGraph pageId={id} /></Suspense>
      </div>
      <div className="inspector-section">
        <div className="inspector-label">History</div>
        <ActivityList entityId={id} updatedAt={page.updatedAt} />
      </div>
    </>
  );
}

function WorkspaceSummary() {
  const tables = useData((s) => s.tables);
  const v = useData((s) => s.versions);
  const ws = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const stats = useMemo(() => {
    let open = 0, done = 0, pages = 0, inbox = 0;
    for (const t of tables.tasks.values()) if (!t.deletedAt) (isTaskOpen(t) ? open++ : done++);
    for (const p of tables.pages.values()) if (!p.deletedAt) pages++;
    for (const c of tables.captures.values()) if (!c.deletedAt && !c.processedAt) inbox++;
    return { open, done, pages, inbox };
    // Versions are the change signal for the in-place maps.
  }, [tables, v.tasks, v.pages, v.captures]);
  return (
    <>
      <div className="inspector-section">
        <div className="inspector-title">{ws?.name}</div>
        <div className="stat-grid">
          <div className="stat"><div className="stat-value">{stats.open.toLocaleString()}</div><div className="stat-label">Open tasks</div></div>
          <div className="stat"><div className="stat-value">{stats.done.toLocaleString()}</div><div className="stat-label">Completed</div></div>
          <div className="stat"><div className="stat-value">{stats.pages.toLocaleString()}</div><div className="stat-label">Pages</div></div>
          <div className="stat"><div className="stat-value">{stats.inbox.toLocaleString()}</div><div className="stat-label">In inbox</div></div>
        </div>
      </div>
      <div className="inspector-section muted" style={{ fontSize: "var(--text-xs)" }}>
        Select a task to see its details here.
      </div>
    </>
  );
}

export function Inspector() {
  const open = useUi((s) => s.inspectorOpen);
  const selection = useUi((s) => s.selection);
  const routeKind = useUi((s) => {
    const id = s.focusedPane === "secondary" && s.panes.secondary ? s.panes.secondary : s.panes.primary;
    const tab = s.tabs.find((t) => t.id === id);
    const r = tab ? currentRoute(tab) : null;
    return r?.kind === "page" ? `page:${r.id}` : (r?.kind ?? "home");
  });

  let title = "Details";
  let body = <WorkspaceSummary />;
  if (selection?.kind === "task") {
    title = "Task";
    body = <TaskDetails id={selection.id} />;
  } else if (routeKind.startsWith("page:")) {
    title = "Page";
    body = <PageInfo id={routeKind.slice(5)} />;
  }

  return (
    <div className="inspector" aria-hidden={!open} inert={!open}>
      <div className="inspector-head">
        <span>{title}</span>
        <IconButton icon={X} label="Close inspector" shortcut="inspector" size="sm" style={{ marginLeft: "auto" }} onClick={toggleInspector} />
      </div>
      <div className="inspector-body">{open && body}</div>
    </div>
  );
}
