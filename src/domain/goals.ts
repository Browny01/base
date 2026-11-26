import type { Goal, GoalLevel, GoalStatus, Id, KeyResult } from "./types";

export const GOAL_LEVELS: Array<{ id: GoalLevel; label: string; short: string }> = [
  { id: "vision", label: "Life vision", short: "Vision" },
  { id: "long", label: "Long-term goal", short: "Long-term" },
  { id: "year", label: "Yearly goal", short: "Year" },
  { id: "quarter", label: "Quarterly goal", short: "Quarter" },
  { id: "month", label: "Monthly goal", short: "Month" },
];
export const levelLabel = (l: GoalLevel) => GOAL_LEVELS.find((x) => x.id === l)!.label;
export const levelRank = (l: GoalLevel) => GOAL_LEVELS.findIndex((x) => x.id === l);
/** The level a child of `l` gets by default. */
export const childLevel = (l: GoalLevel): GoalLevel => GOAL_LEVELS[Math.min(GOAL_LEVELS.length - 1, levelRank(l) + 1)]!.id;

export const GOAL_STATUS: Array<{ id: GoalStatus; label: string }> = [
  { id: "active", label: "Active" },
  { id: "planned", label: "Planned" },
  { id: "opportunity", label: "Opportunity" },
  { id: "achieved", label: "Achieved" },
  { id: "paused", label: "Paused" },
  { id: "dropped", label: "Dropped" },
];
export const statusLabel = (s: GoalStatus) => GOAL_STATUS.find((x) => x.id === s)!.label;

/** Life-roadmap lanes. Users can type their own; these are suggestions. */
export const GOAL_CATEGORIES = [
  "Career", "Business", "Finance", "Education", "Personal development", "Skills", "Health", "Relationships", "Lifestyle", "Other",
];

/** Baseline → target, clamped to 0–1. Works for decreasing targets (e.g. weight, debt). */
export function metricRatio(m: { baseline: number; target: number; current: number }): number {
  const span = m.target - m.baseline;
  if (span === 0) return m.current >= m.target ? 1 : 0;
  return Math.max(0, Math.min(1, (m.current - m.baseline) / span));
}

export const keyResultRatio = (kr: KeyResult) => metricRatio(kr);

export interface GoalContext {
  goals: Map<Id, Goal>;
  childrenOf: Map<Id, Goal[]>;
  /** Progress ratios of projects linked to a goal. */
  projectRatios: (goalId: Id) => number[];
}

/**
 * Goal progress, 0–1, or null when nothing measurable is attached.
 * Achieved = 1. Otherwise the first available of: metric, key results,
 * then the mean of child goals and linked projects (milestones and tasks
 * roll up through project progress).
 */
export function goalProgress(id: Id, ctx: GoalContext, seen = new Set<Id>()): number | null {
  const g = ctx.goals.get(id);
  if (!g || seen.has(id)) return null;
  seen.add(id);
  if (g.status === "achieved") return 1;
  if (g.metric) return metricRatio(g.metric);
  if (g.keyResults.length) return g.keyResults.reduce((a, kr) => a + keyResultRatio(kr), 0) / g.keyResults.length;
  const parts: number[] = [];
  for (const c of ctx.childrenOf.get(id) ?? []) {
    if (c.status === "dropped" || c.archivedAt) continue;
    const p = goalProgress(c.id, ctx, seen);
    if (p !== null) parts.push(p);
  }
  parts.push(...ctx.projectRatios(id));
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
}

export function formatMetric(n: number, unit: string): string {
  const v = Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (!unit) return v;
  if (unit === "$" || unit === "€" || unit === "£") return `${unit}${v}`;
  if (unit === "%") return `${v}%`;
  return `${v} ${unit}`;
}

/** True when `candidate` is `id` or one of its descendants (re-parenting guard). */
export function isDescendant(goals: Map<Id, Goal>, id: Id, candidate: Id): boolean {
  let cur: Id | null = candidate;
  const seen = new Set<Id>();
  while (cur && !seen.has(cur)) {
    if (cur === id) return true;
    seen.add(cur);
    cur = goals.get(cur)?.parentId ?? null;
  }
  return false;
}
