import type { LearningItem, LearningKind, LearningStatus, Skill, SkillKind } from "./types";

export const LEVELS = ["Not started", "Beginner", "Novice", "Intermediate", "Advanced", "Expert"];
export const levelLabel = (n: number) => LEVELS[Math.max(0, Math.min(5, Math.round(n)))]!;

export const SKILL_KINDS: Array<{ id: SkillKind; label: string; plural: string }> = [
  { id: "skill", label: "Skill", plural: "Skills" },
  { id: "interest", label: "Interest", plural: "Interests" },
  { id: "topic", label: "Research topic", plural: "Research topics" },
];
export const skillKindLabel = (k: SkillKind) => SKILL_KINDS.find((x) => x.id === k)!.label;

export const LEARNING_KINDS: Array<{ id: LearningKind; label: string; unit: string }> = [
  { id: "book", label: "Book", unit: "pages" },
  { id: "course", label: "Course", unit: "lessons" },
  { id: "article", label: "Article", unit: "" },
  { id: "video", label: "Video", unit: "min" },
  { id: "podcast", label: "Podcast", unit: "episodes" },
  { id: "paper", label: "Paper", unit: "pages" },
  { id: "other", label: "Other", unit: "" },
];
export const learningKind = (k: LearningKind) => LEARNING_KINDS.find((x) => x.id === k)!;

export const LEARNING_STATUSES: Array<{ id: LearningStatus; label: string }> = [
  { id: "queued", label: "Up next" },
  { id: "active", label: "In progress" },
  { id: "done", label: "Finished" },
  { id: "dropped", label: "Dropped" },
];
export const learningStatusLabel = (s: LearningStatus) => LEARNING_STATUSES.find((x) => x.id === s)!.label;

export const PRIORITY_LABEL = { 1: "High", 2: "Medium", 3: "Low" } as const;

/** Share of the gap from the starting level to the target that has been closed. */
export function skillProgress(s: Pick<Skill, "level" | "targetLevel" | "history" | "roadmap">): { level: number; roadmap: number | null } {
  const steps = s.roadmap.length;
  const done = s.roadmap.filter((x) => x.done).length;
  const target = Math.max(1, s.targetLevel);
  return { level: Math.max(0, Math.min(1, s.level / target)), roadmap: steps ? done / steps : null };
}

export const itemRatio = (i: Pick<LearningItem, "progress" | "total" | "status">) =>
  i.status === "done" ? 1 : i.total && i.total > 0 ? Math.max(0, Math.min(1, i.progress / i.total)) : null;

/** Skills ordered by priority, then the biggest gap to target. */
export function prioritiseSkills<T extends Pick<Skill, "priority" | "level" | "targetLevel" | "sortKey">>(skills: T[]): T[] {
  return [...skills].sort((a, b) => a.priority - b.priority || (b.targetLevel - b.level) - (a.targetLevel - a.level) || a.sortKey - b.sortKey);
}
