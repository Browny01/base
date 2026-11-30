import { memo, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  ChevronDown, ChevronRight, CircleHelp, Clock, Columns2, Copy, EyeOff, FilePlus, FileText, Pin, PinOff,
  Plus, Search, Settings, SquarePen, Trash2, ArrowDown, ArrowUp, Hash, Waypoints,
} from "lucide-react";
import { ProjectRing } from "@/modules/projects/ProjectRing";
import { useData, switchWorkspace, createWorkspace, patchRecord, deletePageTree, restoreFromTrash, getRecord } from "@/data/store";
import {
  useUi, navigate, openTab, toggleSection, moveSection, toggleModuleHidden, togglePageExpanded, currentRoute,
  toggleSplit, forgetRoute, DEFAULT_SECTIONS,
} from "@/state/ui";
import { ContextMenu, DropdownMenu, IconButton, Dialog, Button, type MenuEntry } from "@/design/ui";
import { MODULES, PRIMARY_NAV, type ModuleDef } from "../modules";
import { routeKey, type Route } from "../routes";
import { newPage, openCapture, openPalette, openShortcuts } from "../actions";
import { pageTitle, routeMeta, storeTitleOf } from "../routeMeta";
import { isTaskOpen, type Page } from "@/domain/types";
import { today } from "@/domain/dates";
import { toast } from "@/state/toasts";

/** Key of the route in the focused pane — a string so selectors stay cheap. */
function useActiveKey() {
  return useUi((s) => {
    const id = s.focusedPane === "secondary" && s.panes.secondary ? s.panes.secondary : s.panes.primary;
    const tab = s.tabs.find((t) => t.id === id);
    return tab ? routeKey(currentRoute(tab)) : "home";
  });
}

const openRoute = (route: Route) => (e: MouseEvent) => navigate(route, { newTab: e.metaKey || e.ctrlKey });

function NavItem({
  route,
  icon: Icon,
  label,
  count,
  active,
  menu,
}: {
  route: Route;
  icon: ModuleDef["icon"];
  label: string;
  count?: number;
  active: boolean;
  menu?: MenuEntry[];
}) {
  const item = (
    <button className="nav-item" aria-current={active ? "page" : undefined} onClick={openRoute(route)}>
      <Icon strokeWidth={1.75} />
      <span className="truncate">{label}</span>
      {!!count && <span className="nav-count tabular">{count}</span>}
    </button>
  );
  const items: MenuEntry[] = [
    { label: "Open in new tab", icon: Plus, onSelect: () => openTab(route) },
    { label: "Open in split view", icon: Columns2, onSelect: () => openInSplit(route) },
    ...(menu ?? []),
  ];
  return <ContextMenu items={items}>{item}</ContextMenu>;
}

function openInSplit(route: Route) {
  if (!useUi.getState().panes.secondary) toggleSplit();
  navigate(route, { pane: "secondary" });
}

function Section({
  id,
  title,
  actions,
  children,
}: {
  id: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const collapsed = useUi((s) => s.collapsedSections.includes(id));
  return (
    <div className="nav-section" data-collapsed={collapsed}>
      <ContextMenu
        items={[
          { label: collapsed ? "Expand" : "Collapse", onSelect: () => toggleSection(id) },
          { label: "Move up", icon: ArrowUp, onSelect: () => moveSection(id, -1) },
          { label: "Move down", icon: ArrowDown, onSelect: () => moveSection(id, 1) },
        ]}
      >
        <div className="nav-section-head">
          <button className="truncate" onClick={() => toggleSection(id)} aria-expanded={!collapsed} style={{ display: "flex", alignItems: "center" }}>
            {title}
            <ChevronDown className="section-chev" strokeWidth={2} />
          </button>
          {actions && <span className="section-actions">{actions}</span>}
        </div>
      </ContextMenu>
      <div className="collapse" data-open={!collapsed}>
        <div>
          <div className="nav-group">{children}</div>
        </div>
      </div>
    </div>
  );
}

function pageMenu(p: Page): MenuEntry[] {
  return [
    { label: "Open in new tab", icon: Plus, onSelect: () => openTab({ kind: "page", id: p.id }) },
    { label: "Open in split view", icon: Columns2, onSelect: () => openInSplit({ kind: "page", id: p.id }) },
    { type: "separator" },
    { label: "Add subpage", icon: FilePlus, onSelect: () => {
      togglePageExpanded(p.id, true);
      newPage({ parentId: p.id });
    } },
    {
      label: p.pinned ? "Unpin" : "Pin to sidebar",
      icon: p.pinned ? PinOff : Pin,
      onSelect: () => patchRecord("pages", p.id, { pinned: !p.pinned }, p.pinned ? "Unpin page" : "Pin page"),
    },
    { label: "Copy title", icon: Copy, onSelect: () => void navigator.clipboard?.writeText(pageTitle(p.title)) },
    { type: "separator" },
    { label: "Move to trash", icon: Trash2, danger: true, onSelect: () => deletePage(p.id) },
  ];
}

export function deletePage(id: string) {
  const p = getRecord("pages", id);
  if (!p) return;
  const n = deletePageTree(id);
  forgetRoute({ kind: "page", id });
  toast({
    title: `Moved “${pageTitle(p.title)}”${n > 1 ? ` and ${n - 1} subpage${n > 2 ? "s" : ""}` : ""} to trash`,
    action: { label: "Undo", run: () => restoreFromTrash("pages", id) },
  });
}

const PageNode = memo(function PageNode({ page, depth, childrenOf, activeKey }: {
  page: Page;
  depth: number;
  childrenOf: Map<string | null, Page[]>;
  activeKey: string;
}) {
  const expanded = useUi((s) => s.expandedPages.includes(page.id));
  const kids = childrenOf.get(page.id) ?? [];
  const route: Route = { kind: "page", id: page.id };
  return (
    <>
      <ContextMenu items={() => pageMenu(page)}>
        <button
          className="nav-item"
          style={{ paddingLeft: 8 + depth * 14 }}
          aria-current={activeKey === routeKey(route) ? "page" : undefined}
          onClick={openRoute(route)}
        >
          {kids.length ? (
            <span
              className="nav-twisty"
              role="button"
              aria-label={expanded ? "Collapse" : "Expand"}
              data-open={expanded}
              onClick={(e) => {
                e.stopPropagation();
                togglePageExpanded(page.id);
              }}
            >
              <ChevronRight strokeWidth={2} />
            </span>
          ) : (
            <FileText className="nav-page-icon" strokeWidth={1.75} />
          )}
          <span className="truncate">{pageTitle(page.title)}</span>
          <span
            className="nav-action icon-btn icon-btn-sm"
            role="button"
            aria-label="Add subpage"
            onClick={(e) => {
              e.stopPropagation();
              togglePageExpanded(page.id, true);
              newPage({ parentId: page.id });
            }}
          >
            <Plus strokeWidth={1.75} />
          </span>
        </button>
      </ContextMenu>
      {expanded &&
        kids.map((k) => <PageNode key={k.id} page={k} depth={depth + 1} childrenOf={childrenOf} activeKey={activeKey} />)}
    </>
  );
});

const PAGE_LIMIT = 40;

function usePagesTree() {
  const version = useData((s) => s.versions.pages);
  const pages = useData((s) => s.tables.pages);
  const { childrenOf, pinned, total } = useMemo(() => {
    const childrenOf = new Map<string | null, Page[]>();
    const pinned: Page[] = [];
    let total = 0;
    for (const p of pages.values()) {
      // Daily notes, templates and project pages live in their own places.
      if (p.deletedAt || p.dailyDate || p.journalKind || p.isTemplate || p.projectId || p.recordId) continue;
      total++;
      if (p.pinned) pinned.push(p);
      const list = childrenOf.get(p.parentId) ?? childrenOf.set(p.parentId, []).get(p.parentId)!;
      list.push(p);
    }
    for (const list of childrenOf.values()) list.sort((a, b) => a.sortKey - b.sortKey);
    pinned.sort((a, b) => a.sortKey - b.sortKey);
    return { childrenOf, pinned, total };
  }, [pages, version]);
  const roots = childrenOf.get(null) ?? [];
  return { childrenOf, pinned, roots, total };
}

export function Sidebar() {
  const activeKey = useActiveKey();
  const workspaces = useData((s) => s.workspaces);
  const activeWs = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const adapterKind = useData((s) => s.adapterKind);
  const tables = useData((s) => s.tables);
  const storedOrder = useUi((s) => s.sectionOrder);
  // Sections added in later versions appear even if the saved order predates them.
  const sectionOrder = useMemo(
    () => [...storedOrder, ...DEFAULT_SECTIONS.filter((x) => !storedOrder.includes(x))],
    [storedOrder],
  );
  const projectVersion = useData((s) => s.versions.projects);
  const activeProjects = useMemo(
    () => [...tables.projects.values()].filter((p) => !p.deletedAt && p.status === "active").sort((a, b) => a.sortKey - b.sortKey).slice(0, 12),
    [tables, projectVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const tagVersion = useData((s) => s.versions.tags);
  const tags = useMemo(
    () => [...tables.tags.values()].filter((t) => !t.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [tables, tagVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hidden = useUi((s) => s.hiddenModules);
  const recent = useUi((s) => s.recent);
  const [wsDialog, setWsDialog] = useState(false);

  const taskVersion = useData((s) => s.versions.tasks);
  const captureVersion = useData((s) => s.versions.captures);
  // Recent entries show titles of people, skills and resources; re-render when they change.
  useData((s) => s.versions.people + s.versions.skills + s.versions.resources + s.versions.goals + s.versions.habits);
  const todayCount = useMemo(() => {
    const t = today();
    let n = 0;
    for (const task of tables.tasks.values()) {
      if (!task.deletedAt && isTaskOpen(task) && !task.someday && ((task.dueDate && task.dueDate <= t) || (task.startDate && task.startDate <= t))) n++;
    }
    return n;
  }, [tables, taskVersion]);
  const inboxCount = useMemo(() => {
    let n = 0;
    for (const c of tables.captures.values()) if (!c.deletedAt && !c.processedAt) n++;
    return n;
  }, [tables, captureVersion]);

  const pagesData = usePagesTree();
  const pageTitles = storeTitleOf;

  const sections: Record<string, ReactNode> = {
    projects: activeProjects.length ? (
      <Section
        key="projects"
        id="projects"
        title="Projects"
        actions={<IconButton icon={Plus} label="New project" size="sm" onClick={openRoute({ kind: "projects" })} />}
      >
        {activeProjects.map((p) => (
          <button
            key={p.id}
            className="nav-item"
            aria-current={activeKey.startsWith(`project:${p.id}:`) ? "page" : undefined}
            onClick={openRoute({ kind: "project", id: p.id })}
          >
            <ProjectRing projectId={p.id} color={p.color} />
            <span className="truncate">{p.name}</span>
          </button>
        ))}
      </Section>
    ) : null,
    pinned: pagesData.pinned.length ? (
      <Section key="pinned" id="pinned" title="Pinned">
        {pagesData.pinned.map((p) => (
          <ContextMenu key={p.id} items={() => pageMenu(p)}>
            <button className="nav-item" aria-current={activeKey === `page:${p.id}` ? "page" : undefined} onClick={openRoute({ kind: "page", id: p.id })}>
              <Pin strokeWidth={1.75} />
              <span className="truncate">{pageTitle(p.title)}</span>
            </button>
          </ContextMenu>
        ))}
      </Section>
    ) : null,
    pages: (
      <Section
        key="pages"
        id="pages"
        title="Pages"
        actions={
          <>
            <IconButton icon={Waypoints} label="Graph" size="sm" onClick={openRoute({ kind: "graph" })} />
            <IconButton icon={Plus} label="New page" size="sm" shortcut="new-page" onClick={() => newPage()} />
          </>
        }
      >
        {pagesData.roots.slice(0, PAGE_LIMIT).map((p) => (
          <PageNode key={p.id} page={p} depth={0} childrenOf={pagesData.childrenOf} activeKey={activeKey} />
        ))}
        {pagesData.roots.length > PAGE_LIMIT && (
          <button className="nav-item" onClick={openRoute({ kind: "pages" })}>
            <span className="faint">Show all {pagesData.total} pages</span>
          </button>
        )}
        {!pagesData.roots.length && <div className="nav-empty">No pages yet</div>}
      </Section>
    ),
    tags: tags.length ? (
      <Section key="tags" id="tags" title="Tags">
        {tags.slice(0, 20).map((t) => (
          <button key={t.id} className="nav-item" aria-current={activeKey === `tag:${t.id}` ? "page" : undefined} onClick={openRoute({ kind: "tag", id: t.id })}>
            <Hash strokeWidth={1.75} style={{ color: t.color }} />
            <span className="truncate">{t.name}</span>
          </button>
        ))}
      </Section>
    ) : null,
    modules: (
      <Section key="modules" id="modules" title="Modules">
        {MODULES.filter((m) => !hidden.includes(m.id)).map((m) => (
          <NavItem
            key={m.id}
            route={m.route}
            icon={m.icon}
            label={m.label}
            active={activeKey.split(":")[0] === routeKey(m.route).split(":")[0]}
            menu={[{ type: "separator" }, { label: "Hide from sidebar", icon: EyeOff, onSelect: () => toggleModuleHidden(m.id) }]}
          />
        ))}
      </Section>
    ),
    recent: recent.length ? (
      <Section key="recent" id="recent" title="Recent">
        {recent.slice(0, 6).map((r) => {
          const meta = routeMeta(r, pageTitles);
          if (r.kind === "page" && (!tables.pages.get(r.id) || tables.pages.get(r.id)?.deletedAt)) return null;
          return (
            <button key={routeKey(r)} className="nav-item" onClick={openRoute(r)}>
              <Clock strokeWidth={1.75} />
              <span className="truncate">{meta.title}</span>
            </button>
          );
        })}
      </Section>
    ) : null,
  };

  return (
    <nav className="sidebar" aria-label="Sidebar">
      <div className="sidebar-head" data-tauri-drag-region>
        <DropdownMenu
          width={240}
          trigger={
            <button className="ws-switch grow" aria-label="Switch workspace">
              <span className="ws-mark" style={{ background: activeWs?.color }}>{activeWs?.name.slice(0, 1).toUpperCase()}</span>
              <span className="truncate">{activeWs?.name ?? "Workspace"}</span>
              <ChevronDown className="chev" strokeWidth={2} />
            </button>
          }
          items={[
            { type: "label", label: "Workspaces" },
            ...workspaces.map((w) => ({
              label: w.name,
              checked: w.id === activeWs?.id,
              onSelect: () => void switchWorkspace(w.id),
            })),
            { type: "separator" },
            { label: "New workspace…", icon: Plus, onSelect: () => setWsDialog(true) },
            { label: "Workspace settings", icon: Settings, onSelect: () => navigate({ kind: "settings", section: "workspaces" }) },
          ]}
        />
        <IconButton icon={Search} label="Search" shortcut="palette" onClick={() => openPalette("all")} />
        <IconButton icon={SquarePen} label="Quick capture" shortcut="capture" onClick={openCapture} />
      </div>

      <div className="sidebar-scroll">
        <div className="nav-group">
          {PRIMARY_NAV.map((m) => (
            <NavItem
              key={m.id}
              route={m.route}
              icon={m.icon}
              label={m.label}
              count={m.id === "inbox" ? inboxCount : m.id === "tasks" ? todayCount : undefined}
              active={activeKey.split(":")[0] === routeKey(m.route).split(":")[0]}
            />
          ))}
        </div>
        {sectionOrder.map((id) => sections[id] ?? null)}
      </div>

      <div className="sidebar-foot">
        <IconButton icon={Settings} label="Settings" shortcut="settings" onClick={openRoute({ kind: "settings" })} />
        <IconButton icon={CircleHelp} label="Keyboard shortcuts" shortcut="shortcuts" onClick={openShortcuts} />
        <IconButton icon={Trash2} label="Trash" aria-pressed={activeKey === "trash"} onClick={openRoute({ kind: "trash" })} />
        <span className="storage-badge" title={adapterKind === "sqlite" ? "Stored in SQLite on this device" : "Stored in this browser (IndexedDB)"}>
          Local
        </span>
      </div>

      <NewWorkspaceDialog open={wsDialog} onOpenChange={setWsDialog} />
    </nav>
  );
}

function NewWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const submit = async () => {
    if (!name.trim()) return;
    const ws = await createWorkspace(name);
    await switchWorkspace(ws.id);
    navigate({ kind: "home" });
    setName("");
    onOpenChange(false);
    toast({ title: `Created ${ws.name}`, tone: "success" });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New workspace"
      initialFocus={() => ref.current}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={!name.trim()}>Create workspace</Button>
        </>
      }
    >
      <div className="dialog-body">
        <input
          ref={ref}
          className="input"
          placeholder="e.g. Personal, Studio, Side project"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
          aria-label="Workspace name"
        />
        <p className="muted" style={{ fontSize: "var(--text-xs)", marginTop: 8 }}>
          Workspaces keep personal and business information separate. Each one is stored locally.
        </p>
      </div>
    </Dialog>
  );
}
