import { toast } from "@/state/toasts";
import { deleteGoal, getRecord, patchRecord, undo, useData } from "@/data/store";
import { GOAL_CATEGORIES, GOAL_LEVELS, GOAL_STATUS, isDescendant, levelRank } from "@/domain/goals";
import type { Goal, Id } from "@/domain/types";
import type { MenuEntry } from "@/design/ui";

/** Circular progress in a colour. `ratio` null draws an empty, dashed ring. */
export function Ring({ ratio, color, size = 16 }: { ratio: number | null; color: string; size?: number }) {
  const r = size / 2 - 1.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="project-ring" aria-label={ratio === null ? "No measure" : `${Math.round(ratio * 100)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeOpacity={0.3} strokeWidth={1.75} strokeDasharray={ratio === null ? "2 2" : undefined} />
      {ratio !== null && (
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={1.75}
          strokeDasharray={`${c * ratio} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dasharray var(--dur-layout) var(--ease-out)" }}
        />
      )}
    </svg>
  );
}

export const pctLabel = (r: number | null | undefined) => (r === null || r === undefined ? "—" : `${Math.round(r * 100)}%`);

export function levelMenu(g: Goal): MenuEntry[] {
  return GOAL_LEVELS.map((l) => ({ label: l.label, checked: g.level === l.id, onSelect: () => patchRecord("goals", g.id, { level: l.id }, "Set goal level") }));
}

export function statusMenu(g: Goal): MenuEntry[] {
  return GOAL_STATUS.map((s) => ({ label: s.label, checked: g.status === s.id, onSelect: () => patchRecord("goals", g.id, { status: s.id }, "Set goal status") }));
}

export function categoryMenu(g: Goal): MenuEntry[] {
  const used = new Set<string>(GOAL_CATEGORIES);
  for (const x of useData.getState().tables.goals.values()) if (x.category && !x.deletedAt) used.add(x.category);
  return [
    { label: "No category", checked: !g.category, onSelect: () => patchRecord("goals", g.id, { category: "" }, "Clear category") },
    ...[...used].map((c) => ({ label: c, checked: g.category === c, onSelect: () => patchRecord("goals", g.id, { category: c }, "Set category") })),
  ];
}

/** Possible parents: any goal at a higher level that isn't this goal or below it. */
export function parentMenu(g: Goal): MenuEntry[] {
  const goals = useData.getState().tables.goals;
  const options = [...goals.values()]
    .filter((x) => !x.deletedAt && !x.archivedAt && levelRank(x.level) < levelRank(g.level) && !isDescendant(goals, g.id, x.id))
    .sort((a, b) => levelRank(a.level) - levelRank(b.level) || a.sortKey - b.sortKey);
  return [
    { label: "No parent", checked: !g.parentId, onSelect: () => patchRecord("goals", g.id, { parentId: null }, "Move goal") },
    ...options.map((x) => ({ label: x.name, checked: g.parentId === x.id, onSelect: () => patchRecord("goals", g.id, { parentId: x.id }, "Move goal") })),
  ];
}

export function removeGoal(id: Id) {
  const g = getRecord("goals", id);
  if (!g) return;
  deleteGoal(id);
  toast({ title: `Deleted “${g.name}”`, action: { label: "Undo", run: () => undo() } });
}

export function toggleArchive(g: Goal) {
  patchRecord("goals", g.id, { archivedAt: g.archivedAt ? null : Date.now() }, g.archivedAt ? "Unarchive goal" : "Archive goal");
}
