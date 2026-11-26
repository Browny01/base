import { useEffect, useMemo, useRef, useState } from "react";
import { FolderKanban, Layers, Plus } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState, Kbd, PriorityIcon, Segmented, type MenuEntry } from "@/design/ui";
import {
  createArea, createProject, loadPortfolio, projectProgress, softDelete, patchRecord, switchWorkspace, useData, type PortfolioEntry,
} from "@/data/store";
import { formatDueDate, today } from "@/domain/dates";
import { PROJECT_STATUS_LABEL, type Project, type ProjectStatus } from "@/domain/types";
import { navigate, openTab } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { ProjectRing } from "./ProjectRing";
import { ProgressBar, STATUS_ICON, STATUS_ORDER, statusMenu } from "./projectUi";
import { Roadmap, type RoadmapGroup } from "./Roadmap";

export function deleteProject(p: Project) {
  softDelete("projects", [p.id], "Delete project");
  toast({ title: `Deleted “${p.name}”`, action: { label: "Undo", run: () => patchRecord("projects", p.id, { deletedAt: null }, "Restore project") } });
}

type View = "list" | "roadmap";
type Group = "status" | "area";
type Scope = "workspace" | "all";

/** Opens a project, switching workspace first if it lives in another one. */
async function openProject(workspaceId: string, projectId: string) {
  if (useData.getState().activeWorkspaceId !== workspaceId) await switchWorkspace(workspaceId);
  navigate({ kind: "project", id: projectId });
}

export function areaMenu(p: Project): MenuEntry[] {
  const areas = [...useData.getState().tables.areas.values()].filter((a) => !a.deletedAt);
  return [
    { label: "No area", checked: !p.areaId, onSelect: () => patchRecord("projects", p.id, { areaId: null }, "Clear area") },
    ...areas.map((a) => ({ label: a.name, checked: a.id === p.areaId, onSelect: () => patchRecord("projects", p.id, { areaId: a.id }, "Set area") })),
  ];
}

export default function ProjectsListView({ scrollKey }: { scrollKey: string }) {
  const projects = useData((s) => s.tables.projects);
  const areas = useData((s) => s.tables.areas);
  const milestones = useData((s) => s.tables.milestones);
  const pv = useData((s) => s.versions.projects);
  const av = useData((s) => s.versions.areas);
  const mv = useData((s) => s.versions.milestones);
  const tv = useData((s) => s.versions.tasks);
  const activeWs = useData((s) => s.activeWorkspaceId);
  const [composing, setComposing] = useState(false);
  const [areaDraft, setAreaDraft] = useState<string | null>(null);
  const [view, setView] = useState<View>("list");
  const [group, setGroup] = useState<Group>("status");
  const [scope, setScope] = useState<Scope>("workspace");
  const [portfolio, setPortfolio] = useState<PortfolioEntry[] | null>(null);
  const { focused } = usePane();

  useEffect(() => {
    if (scope !== "all") return;
    let live = true;
    void loadPortfolio().then((p) => live && setPortfolio(p));
    return () => {
      live = false;
    };
  }, [scope, pv, tv, mv]);

  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => {
      e.preventDefault();
      setComposing(true);
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused]);

  // Entries to show: this workspace from memory, or every workspace.
  const entries = useMemo(() => {
    if (scope === "all" && portfolio) return portfolio;
    const ws = useData.getState().workspaces.find((w) => w.id === activeWs)!;
    const progress = new Map<string, ReturnType<typeof projectProgress>>();
    for (const p of projects.values()) progress.set(p.id, projectProgress(p.id));
    return [{
      workspace: ws,
      projects: [...projects.values()].filter((p) => !p.deletedAt),
      milestones: [...milestones.values()].filter((m) => !m.deletedAt),
      areas: [...areas.values()].filter((a) => !a.deletedAt),
      progress,
    }] as PortfolioEntry[];
  }, [scope, portfolio, projects, milestones, areas, pv, av, mv, tv, activeWs]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const out: Array<RoadmapGroup & { workspaceId: string }> = [];
    for (const e of entries) {
      const prefix = scope === "all" ? `${e.workspace.name} · ` : "";
      if (group === "status") {
        for (const s of STATUS_ORDER) {
          const items = e.projects.filter((p) => p.status === s).sort((a, b) => a.sortKey - b.sortKey);
          if (items.length) out.push({ key: `${e.workspace.id}:${s}`, label: prefix + PROJECT_STATUS_LABEL[s], projects: items, workspaceId: e.workspace.id });
        }
      } else {
        const known = new Set(e.areas.map((a) => a.id));
        for (const a of [...e.areas].sort((x, y) => x.sortKey - y.sortKey)) {
          const items = e.projects.filter((p) => p.areaId === a.id);
          out.push({ key: a.id, label: prefix + a.name, color: a.color, projects: items, workspaceId: e.workspace.id });
        }
        const none = e.projects.filter((p) => !p.areaId || !known.has(p.areaId));
        if (none.length) out.push({ key: `${e.workspace.id}:none`, label: prefix + "No area", projects: none, workspaceId: e.workspace.id });
      }
    }
    return out;
  }, [entries, group, scope]);

  const progressOf = (p: Project) => entries.find((e) => e.workspace.id === p.workspaceId)?.progress.get(p.id);
  const allMilestones = entries.flatMap((e) => e.milestones);
  const t = today();
  const empty = !groups.some((g) => g.projects.length) && !groups.length;

  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setAreaDraft("")}><Layers strokeWidth={1.75} /> New area</Button>
            <Button size="sm" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New project <Kbd keys="c" /></Button>
          </>
        }
      />
      <div className="view-toolbar projects-toolbar">
        <Segmented<View> label="View" value={view} onChange={setView} options={[{ value: "list", label: "List" }, { value: "roadmap", label: "Roadmap" }]} />
        <Segmented<Group> label="Group by" value={group} onChange={setGroup} options={[{ value: "status", label: "By status" }, { value: "area", label: "By area" }]} />
        <Segmented<Scope> label="Scope" value={scope} onChange={setScope} options={[{ value: "workspace", label: "This workspace" }, { value: "all", label: "All workspaces" }]} />
      </div>
      {composing && <NewProject onClose={() => setComposing(false)} />}
      {areaDraft !== null && <NewArea onClose={() => setAreaDraft(null)} onCreated={() => setGroup("area")} />}
      <PaneBody scrollKey={scrollKey}>
        {empty && !composing ? (
          <EmptyState icon={FolderKanban} title="No projects yet" actions={<Button variant="secondary" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New project</Button>}>
            Projects group tasks, milestones and documents. Areas group projects (e.g. Health, Systemly, Studies).
          </EmptyState>
        ) : view === "roadmap" ? (
          <Roadmap groups={groups} milestones={allMilestones} progress={progressOf} canOpen={() => true} />
        ) : (
          <div className="projects-table" role="table" aria-label="Projects">
            <div className="projects-row projects-head" role="row">
              <span role="columnheader">Name</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">Progress</span>
              <span role="columnheader">Target</span>
              <span role="columnheader">Priority</span>
            </div>
            {groups.map((g) => (
              <div key={g.key} role="rowgroup">
                <div className="list-group-head projects-group area-head">
                  {g.color ? <span className="tag-dot" style={{ background: g.color }} /> : null}
                  {group === "area" && scope === "workspace" && areas.has(g.key) ? (
                    <input
                      className="area-name-input"
                      defaultValue={g.label}
                      aria-label="Area name"
                      onBlur={(e) => e.target.value.trim() && e.target.value !== g.label && patchRecord("areas", g.key, { name: e.target.value.trim() }, "Rename area")}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    />
                  ) : (
                    g.label
                  )}
                  <span className="faint tabular">{g.projects.length}</span>
                  {group === "area" && scope === "workspace" && areas.has(g.key) && (
                    <button className="home-more" onClick={() => {
                      const id = g.key;
                      softDelete("areas", [id], "Delete area");
                      toast({ title: "Area deleted", description: "Its projects are kept.", action: { label: "Undo", run: () => patchRecord("areas", id, { deletedAt: null }, "Restore area") } });
                    }}>Delete area</button>
                  )}
                </div>
                {g.projects.map((p) => {
                  const prog = progressOf(p) ?? { total: 0, done: 0, ratio: 0 };
                  const local = p.workspaceId === activeWs;
                  const Icon = STATUS_ICON[p.status as ProjectStatus];
                  const overdue = p.targetDate && p.targetDate < t && p.status !== "completed";
                  return (
                    <ContextMenu
                      key={p.id}
                      items={local ? [
                        { label: "Open in new tab", onSelect: () => openTab({ kind: "project", id: p.id }) },
                        { type: "submenu", label: "Status", items: statusMenu(p.id, p.status) },
                        { type: "submenu", label: "Area", items: areaMenu(p) },
                        { type: "separator" },
                        { label: "Delete project", danger: true, onSelect: () => deleteProject(p) },
                      ] : [{ label: "Open (switches workspace)", onSelect: () => void openProject(p.workspaceId, p.id) }]}
                    >
                      <div role="row" className="projects-row" onClick={(e) => (local ? navigate({ kind: "project", id: p.id }, { newTab: e.metaKey || e.ctrlKey }) : void openProject(p.workspaceId, p.id))}>
                        <span className="projects-name">
                          {local ? <ProjectRing projectId={p.id} color={p.color} size={16} /> : <span className="tag-dot" style={{ background: p.color }} />}
                          <span className="truncate">{p.name}</span>
                        </span>
                        <span onClick={(e) => local && e.stopPropagation()}>
                          {local ? (
                            <DropdownMenu trigger={<button className="prop-btn"><Icon size={14} strokeWidth={1.75} />{PROJECT_STATUS_LABEL[p.status]}</button>} items={statusMenu(p.id, p.status)} />
                          ) : (
                            <span className="prop-btn"><Icon size={14} strokeWidth={1.75} />{PROJECT_STATUS_LABEL[p.status]}</span>
                          )}
                        </span>
                        <span className="projects-progress">
                          <ProgressBar ratio={prog.ratio} color={p.color} />
                          <span className="faint tabular">{prog.total ? `${prog.done}/${prog.total}` : "—"}</span>
                        </span>
                        <span className="tabular" data-tone={overdue ? "danger" : undefined}>{p.targetDate ? formatDueDate(p.targetDate, t) : <span className="faint">—</span>}</span>
                        <span><PriorityIcon level={p.priority} /></span>
                      </div>
                    </ContextMenu>
                  );
                })}
                {!g.projects.length && <div className="faint" style={{ padding: "4px 24px 8px", fontSize: "var(--text-xs)" }}>No projects in this area yet. Set a project's area from its menu.</div>}
              </div>
            ))}
          </div>
        )}
      </PaneBody>
    </>
  );
}

function NewProject({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="composer">
      <FolderKanban size={15} strokeWidth={1.75} className="faint" />
      <input
        ref={ref}
        className="composer-input"
        placeholder="Project name"
        aria-label="New project name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            const p = createProject({ name: name.trim() });
            onClose();
            navigate({ kind: "project", id: p.id });
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !name.trim() && onClose()}
      />
      <span className="composer-hint"><Kbd keys="enter" /> create</span>
    </div>
  );
}

function NewArea({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="composer">
      <Layers size={15} strokeWidth={1.75} className="faint" />
      <input
        ref={ref}
        className="composer-input"
        placeholder="Area name, e.g. Health, Systemly, Studies"
        aria-label="New area name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            createArea(name);
            onCreated();
            onClose();
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !name.trim() && onClose()}
      />
      <span className="composer-hint"><Kbd keys="enter" /> create</span>
    </div>
  );
}
