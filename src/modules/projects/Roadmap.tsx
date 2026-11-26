import { useMemo } from "react";
import { Diamond, FolderKanban } from "lucide-react";
import { EmptyState } from "@/design/ui";
import { addDays, formatDueDate, parseLocalDate, toLocalDate, today } from "@/domain/dates";
import { PROJECT_STATUS_LABEL, type Milestone, type Project } from "@/domain/types";
import type { ProjectProgress } from "@/data/store";
import { navigate } from "@/state/ui";

export interface RoadmapGroup {
  key: string;
  label: string;
  color?: string;
  projects: Project[];
}

/**
 * All projects on one time axis: a bar from start to target, milestones as
 * diamonds, today as a line. Projects without dates show as a dot at creation.
 */
export function Roadmap({
  groups,
  milestones,
  progress,
  canOpen,
}: {
  groups: RoadmapGroup[];
  milestones: Milestone[];
  progress: (p: Project) => ProjectProgress | undefined;
  canOpen: (p: Project) => boolean;
}) {
  const t0 = today();
  const all = groups.flatMap((g) => g.projects);
  const { min, days, DAY } = useMemo(() => {
    const dates = [t0, ...all.flatMap((p) => [p.startDate, p.targetDate, toLocalDate(new Date(p.createdAt))]), ...milestones.map((m) => m.targetDate)].filter(Boolean) as string[];
    const min = addDays(dates.reduce((a, b) => (a < b ? a : b)), -7);
    const max = addDays(dates.reduce((a, b) => (a > b ? a : b)), 21);
    const days = Math.round((parseLocalDate(max).getTime() - parseLocalDate(min).getTime()) / 86_400_000) + 1;
    return { min, days, DAY: days > 400 ? 3 : days > 180 ? 5 : days > 90 ? 9 : 16 };
  }, [all, milestones, t0]);
  if (!all.length) return <EmptyState icon={FolderKanban} title="No projects to plot">Give projects a start and target date to see them on the roadmap.</EmptyState>;
  const x = (d: string) => Math.round((parseLocalDate(d).getTime() - parseLocalDate(min).getTime()) / 86_400_000) * DAY;
  const months: Array<{ label: string; left: number }> = [];
  for (let i = 0; i < days; i++) {
    const d = parseLocalDate(addDays(min, i));
    if (d.getDate() === 1 || i === 0) months.push({ label: d.toLocaleDateString(undefined, { month: "short", year: d.getMonth() === 0 || i === 0 ? "numeric" : undefined }), left: i * DAY });
  }
  const msBy = new Map<string, Milestone[]>();
  for (const m of milestones) (msBy.get(m.projectId) ?? msBy.set(m.projectId, []).get(m.projectId)!).push(m);
  return (
    <div className="timeline roadmap">
      <div className="timeline-canvas" style={{ width: days * DAY + 260 }}>
        <div className="timeline-grid" style={{ width: days * DAY, marginLeft: 260 }}>
          {months.map((m) => <span key={m.left} className="timeline-month" style={{ left: m.left }}>{m.label}</span>)}
          <span className="timeline-today" style={{ left: x(t0) + DAY / 2 }} title="Today" />
        </div>
        <div className="timeline-rows">
          {groups.map((g) => (
            <div key={g.key}>
              <div className="roadmap-group"><span className="tag-dot" style={{ background: g.color ?? "var(--fg-faint)" }} /> {g.label} <span className="faint tabular">{g.projects.length}</span></div>
              {g.projects.map((p) => {
                const prog = progress(p);
                const start = p.startDate ?? toLocalDate(new Date(p.createdAt));
                const end = p.targetDate;
                const open = canOpen(p);
                return (
                  <div key={p.id} className="timeline-row" data-clickable={open || undefined} onClick={() => open && navigate({ kind: "project", id: p.id })}>
                    <span className="timeline-label truncate" style={{ width: 260 }}>
                      <span className="tag-dot" style={{ background: p.color }} />
                      <span className="truncate">{p.name}</span>
                      <span className="faint roadmap-status">{PROJECT_STATUS_LABEL[p.status]}</span>
                    </span>
                    {end ? (
                      <span
                        className="timeline-bar roadmap-bar"
                        data-done={p.status === "completed" || undefined}
                        style={{ left: 260 + x(start), width: Math.max(DAY, x(end) - x(start) + DAY), background: `color-mix(in oklab, ${p.color} 30%, transparent)` }}
                        title={`${p.name} · ${formatDueDate(start, t0)} → ${formatDueDate(end, t0)}${prog ? ` · ${Math.round(prog.ratio * 100)}%` : ""}`}
                      >
                        <span className="roadmap-fill" style={{ width: `${Math.round((prog?.ratio ?? 0) * 100)}%`, background: p.color }} />
                      </span>
                    ) : (
                      <span className="roadmap-dot" style={{ left: 260 + x(start) + DAY / 2, background: p.color }} title={`${p.name} · no target date`} />
                    )}
                    {(msBy.get(p.id) ?? []).filter((m) => m.targetDate).map((m) => (
                      <span key={m.id} className="timeline-diamond" style={{ left: 260 + x(m.targetDate!) + DAY / 2, color: p.color }} title={`${m.name} · ${formatDueDate(m.targetDate!, t0)}`}>
                        <Diamond size={12} strokeWidth={2} fill={m.completedAt ? "currentColor" : "var(--bg-content)"} />
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
