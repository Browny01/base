import { useEffect, useMemo, useRef, useState } from "react";
import { FolderKanban, Plus } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState, Kbd, PriorityIcon } from "@/design/ui";
import { createProject, projectProgress, softDelete, patchRecord, useData } from "@/data/store";
import { formatDueDate, today } from "@/domain/dates";
import { PROJECT_STATUS_LABEL, type Project } from "@/domain/types";
import { navigate, openTab } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { ProjectRing } from "./ProjectRing";
import { ProgressBar, STATUS_ICON, STATUS_ORDER, statusMenu } from "./projectUi";

export function deleteProject(p: Project) {
  softDelete("projects", [p.id], "Delete project");
  toast({ title: `Deleted “${p.name}”`, action: { label: "Undo", run: () => patchRecord("projects", p.id, { deletedAt: null }, "Restore project") } });
}

export default function ProjectsListView({ scrollKey }: { scrollKey: string }) {
  const projects = useData((s) => s.tables.projects);
  const pv = useData((s) => s.versions.projects);
  const tv = useData((s) => s.versions.tasks);
  const [composing, setComposing] = useState(false);
  const { focused } = usePane();

  const groups = useMemo(() => {
    const live = [...projects.values()].filter((p) => !p.deletedAt);
    return STATUS_ORDER.map((s) => ({ status: s, items: live.filter((p) => p.status === s).sort((a, b) => a.sortKey - b.sortKey) })).filter((g) => g.items.length);
  }, [projects, pv]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => {
      e.preventDefault();
      setComposing(true);
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused]);

  const t = today();
  return (
    <>
      <PaneHeader actions={<Button size="sm" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New project <Kbd keys="c" /></Button>} />
      {composing && <NewProject onClose={() => setComposing(false)} />}
      <PaneBody scrollKey={scrollKey}>
        {!groups.length && !composing ? (
          <EmptyState icon={FolderKanban} title="No projects yet" actions={<Button variant="secondary" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New project</Button>}>
            Projects group tasks, milestones and documents. Progress rolls up from their tasks.
          </EmptyState>
        ) : (
          <div className="projects-table" role="table" aria-label="Projects">
            <div className="projects-row projects-head" role="row">
              <span role="columnheader">Name</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">Progress</span>
              <span role="columnheader">Target</span>
              <span role="columnheader">Priority</span>
            </div>
            {groups.map((g) => {
              const Icon = STATUS_ICON[g.status];
              return (
                <div key={g.status} role="rowgroup">
                  <div className="list-group-head projects-group"><Icon size={13} strokeWidth={2} /> {PROJECT_STATUS_LABEL[g.status]} <span className="faint tabular">{g.items.length}</span></div>
                  {g.items.map((p) => {
                    const prog = projectProgress(p.id);
                    void tv;
                    const overdue = p.targetDate && p.targetDate < t && p.status !== "completed";
                    return (
                      <ContextMenu
                        key={p.id}
                        items={[
                          { label: "Open in new tab", onSelect: () => openTab({ kind: "project", id: p.id }) },
                          { type: "submenu", label: "Status", items: statusMenu(p.id, p.status) },
                          { type: "separator" },
                          { label: "Delete project", danger: true, onSelect: () => deleteProject(p) },
                        ]}
                      >
                        <div role="row" className="projects-row" onClick={(e) => navigate({ kind: "project", id: p.id }, { newTab: e.metaKey || e.ctrlKey })}>
                          <span className="projects-name">
                            <ProjectRing projectId={p.id} color={p.color} size={16} />
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span onClick={(e) => e.stopPropagation()}>
                            <DropdownMenu
                              trigger={<button className="prop-btn"><Icon size={14} strokeWidth={1.75} />{PROJECT_STATUS_LABEL[p.status]}</button>}
                              items={statusMenu(p.id, p.status)}
                            />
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
                </div>
              );
            })}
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
