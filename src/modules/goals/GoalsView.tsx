import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Plus, Target } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState, Kbd, Segmented, type MenuEntry } from "@/design/ui";
import { createGoal, goalIndex, useData } from "@/data/store";
import { childLevel, GOAL_LEVELS, levelRank, statusLabel } from "@/domain/goals";
import { formatDueDate, today } from "@/domain/dates";
import type { Goal, GoalLevel, Id } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import type { GoalsView as View } from "@/app/routes";
import { ProgressBar } from "../projects/projectUi";
import { pctLabel, removeGoal, Ring, statusMenu, toggleArchive } from "./goalUi";
import { LifeRoadmap } from "./LifeRoadmap";

type Filter = "active" | "all" | "archived";

export function useGoals() {
  const goals = useData((s) => s.tables.goals);
  useData((s) => s.versions.goals);
  useData((s) => s.versions.projects);
  useData((s) => s.versions.tasks);
  return { goals, index: goalIndex() };
}

const visible = (g: Goal, f: Filter) =>
  !g.deletedAt && (f === "archived" ? !!g.archivedAt : f === "all" ? !g.archivedAt : !g.archivedAt && g.status !== "dropped" && g.status !== "achieved");

export default function GoalsView({ view, scrollKey }: { view: View; scrollKey: string }) {
  const { goals, index } = useGoals();
  const [filter, setFilter] = useState<Filter>("active");
  const [composer, setComposer] = useState<{ parentId: Id | null; level: GoalLevel } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<Id>>(() => new Set());
  const { focused } = usePane();

  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => {
      e.preventDefault();
      setComposer({ parentId: null, level: "year" });
    };
    window.addEventListener("base:new", onNew);
    return () => window.removeEventListener("base:new", onNew);
  }, [focused]);

  const list = useMemo(() => [...goals.values()].filter((g) => visible(g, filter)), [goals, filter, index]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => new Set(list.map((g) => g.id)), [list]);
  // Roots: no parent, or a parent that's filtered out.
  const roots = useMemo(
    () => list.filter((g) => !g.parentId || !shown.has(g.parentId)).sort((a, b) => levelRank(a.level) - levelRank(b.level) || a.sortKey - b.sortKey),
    [list, shown],
  );

  const rows: Array<{ goal: Goal; depth: number; hasChildren: boolean }> = [];
  const walk = (g: Goal, depth: number, seen: Set<Id>) => {
    if (seen.has(g.id)) return;
    seen.add(g.id);
    const kids = (index.childrenOf.get(g.id) ?? []).filter((c) => shown.has(c.id));
    rows.push({ goal: g, depth, hasChildren: kids.length > 0 });
    if (!collapsed.has(g.id)) for (const k of kids) walk(k, depth + 1, seen);
  };
  const seen = new Set<Id>();
  for (const r of roots) walk(r, 0, seen);

  const toggle = (id: Id) => setCollapsed((c) => {
    const n = new Set(c);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <>
      <PaneHeader
        actions={<Button size="sm" onClick={() => setComposer({ parentId: null, level: "year" })}><Plus strokeWidth={1.75} /> New goal <Kbd keys="c" /></Button>}
      />
      <div className="view-toolbar projects-toolbar">
        <Segmented<View> label="View" value={view} onChange={(v) => navigate({ kind: "goals", view: v })} options={[{ value: "tree", label: "Goals" }, { value: "roadmap", label: "Life roadmap" }]} />
        <Segmented<Filter> label="Show" value={filter} onChange={setFilter} options={[{ value: "active", label: "In progress" }, { value: "all", label: "All" }, { value: "archived", label: "Archived" }]} />
      </div>
      {composer && !composer.parentId && <GoalComposer {...composer} onClose={() => setComposer(null)} />}
      <PaneBody scrollKey={scrollKey}>
        {!list.length && !composer ? (
          <EmptyState
            icon={Target}
            title={filter === "archived" ? "No archived goals" : "No goals yet"}
            actions={filter !== "archived" && <Button variant="secondary" onClick={() => setComposer({ parentId: null, level: "vision" })}><Plus strokeWidth={1.75} /> Write your life vision</Button>}
          >
            Start with a life vision, break it into long-term and yearly goals, then link projects and habits that move them forward.
          </EmptyState>
        ) : view === "roadmap" ? (
          <LifeRoadmap goals={list} progress={index.progress} />
        ) : (
          <div className="goal-tree" role="tree" aria-label="Goals">
            {rows.map(({ goal, depth, hasChildren }) => (
              <div key={goal.id}>
                <GoalRow
                  goal={goal}
                  depth={depth}
                  ratio={index.progress.get(goal.id) ?? null}
                  hasChildren={hasChildren}
                  expanded={!collapsed.has(goal.id)}
                  onToggle={() => toggle(goal.id)}
                  onAddChild={() => {
                    setCollapsed((c) => {
                      const n = new Set(c);
                      n.delete(goal.id);
                      return n;
                    });
                    setComposer({ parentId: goal.id, level: childLevel(goal.level) });
                  }}
                />
                {composer?.parentId === goal.id && (
                  <div style={{ paddingLeft: (depth + 1) * 22 }}>
                    <GoalComposer {...composer} onClose={() => setComposer(null)} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </PaneBody>
    </>
  );
}

function GoalRow({ goal, depth, ratio, hasChildren, expanded, onToggle, onAddChild }: {
  goal: Goal; depth: number; ratio: number | null; hasChildren: boolean; expanded: boolean; onToggle: () => void; onAddChild: () => void;
}) {
  const t = today();
  const overdue = goal.targetDate && goal.targetDate < t && goal.status !== "achieved";
  const menu = (): MenuEntry[] => [
    { label: "Add sub-goal", icon: Plus, onSelect: onAddChild },
    { type: "submenu", label: "Status", items: statusMenu(goal) },
    { label: goal.archivedAt ? "Unarchive" : "Archive", onSelect: () => toggleArchive(goal) },
    { type: "separator" },
    { label: "Delete goal", danger: true, onSelect: () => removeGoal(goal.id) },
  ];
  return (
    <ContextMenu items={menu}>
      <div
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
        aria-level={depth + 1}
        className="goal-row"
        data-status={goal.status}
        data-level={goal.level}
        style={{ paddingLeft: 12 + depth * 22 }}
        onClick={(e) => navigate({ kind: "goal", id: goal.id }, { newTab: e.metaKey || e.ctrlKey })}
      >
        <button
          className="goal-chevron"
          aria-label={expanded ? "Collapse" : "Expand"}
          data-open={expanded || undefined}
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
          onClick={(e) => (e.stopPropagation(), onToggle())}
        >
          <ChevronRight size={13} strokeWidth={2} />
        </button>
        <Ring ratio={ratio} color={goal.color} size={16} />
        <span className="goal-name truncate">{goal.name}</span>
        <span className="goal-level">{GOAL_LEVELS.find((l) => l.id === goal.level)!.short}</span>
        {goal.status !== "active" && <span className="chip" data-tone={goal.status === "achieved" ? "accent" : undefined}>{statusLabel(goal.status)}</span>}
        {goal.category && <span className="faint goal-cat truncate">{goal.category}</span>}
        <span className="goal-row-progress">
          {ratio !== null && <ProgressBar ratio={ratio} color={goal.color} />}
          <span className="tabular faint">{pctLabel(ratio)}</span>
        </span>
        <span className="goal-date tabular" data-tone={overdue ? "danger" : undefined}>{goal.targetDate ? formatDueDate(goal.targetDate, t) : ""}</span>
        <button className="goal-add" aria-label={`Add sub-goal to ${goal.name}`} onClick={(e) => (e.stopPropagation(), onAddChild())}>
          <Plus size={13} strokeWidth={2} />
        </button>
      </div>
    </ContextMenu>
  );
}

function GoalComposer({ parentId, level: initialLevel, onClose }: { parentId: Id | null; level: GoalLevel; onClose: () => void }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState<GoalLevel>(initialLevel);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const parent = useData((s) => (parentId ? s.tables.goals.get(parentId) : undefined));
  const levels = GOAL_LEVELS.filter((l) => !parent || levelRank(l.id) > levelRank(parent.level));
  return (
    <div className="composer">
      <Target size={15} strokeWidth={1.75} className="faint" />
      <input
        ref={ref}
        className="composer-input"
        placeholder={parent ? `Sub-goal of “${parent.name}”` : "Goal name"}
        aria-label="New goal name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            createGoal({ name, level, parentId });
            setName("");
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={(e) => !name.trim() && !e.relatedTarget?.closest(".menu, .composer") && onClose()}
      />
      <DropdownMenu
        align="end"
        trigger={<button className="prop-btn">{GOAL_LEVELS.find((l) => l.id === level)!.label}</button>}
        items={(levels.length ? levels : GOAL_LEVELS.slice(-1)).map((l) => ({ label: l.label, checked: l.id === level, onSelect: () => (setLevel(l.id), ref.current?.focus()) }))}
      />
      <span className="composer-hint"><Kbd keys="enter" /> add</span>
    </div>
  );
}
