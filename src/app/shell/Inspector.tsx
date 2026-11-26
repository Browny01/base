import { useMemo } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/design/ui";
import { useUi, toggleInspector, currentRoute } from "@/state/ui";
import { useData } from "@/data/store";
import { TaskDetails } from "@/modules/tasks/TaskDetails";
import { formatRelativeTime } from "@/domain/dates";
import { isTaskOpen } from "@/domain/types";
import { pageTitle } from "../routeMeta";

function PageInfo({ id }: { id: string }) {
  const page = useData((s) => s.tables.pages.get(id));
  if (!page) return null;
  const words = page.content.trim() ? page.content.trim().split(/\s+/).length : 0;
  return (
    <>
      <div className="inspector-section">
        <div className="inspector-title selectable">{pageTitle(page.title)}</div>
        <div className="prop-row"><span>Created</span><span>{formatRelativeTime(page.createdAt)}</span></div>
        <div className="prop-row"><span>Updated</span><span>{formatRelativeTime(page.updatedAt)}</span></div>
        <div className="prop-row"><span>Pinned</span><span>{page.pinned ? "Yes" : "No"}</span></div>
      </div>
      <div className="inspector-section">
        <div className="inspector-label">Statistics</div>
        <div className="stat-grid">
          <div className="stat"><div className="stat-value">{words.toLocaleString()}</div><div className="stat-label">Words</div></div>
          <div className="stat"><div className="stat-value">{Math.max(1, Math.round(words / 230))} min</div><div className="stat-label">Reading time</div></div>
        </div>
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
