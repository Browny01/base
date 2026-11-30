import { addDays, parseLocalDate } from "./dates";
import { firstDay, isMet, isScheduled } from "./habits";
import { metricRatio } from "./goals";
import type { DocNode, Goal, GoalCheckIn, Habit, HabitLog, Id, LocalDate, Milestone, Page, Project, Task, TimeEntry } from "./types";

/**
 * What happened in a period, computed from existing records (no AI, no copies).
 * Review pages show this live; "Insert summary" writes a snapshot into the page.
 */
export interface ReviewSummary {
  from: LocalDate;
  to: LocalDate;
  completedTasks: Task[];
  createdTasks: number;
  milestones: Milestone[];
  projects: Array<{ project: Project; completed: number; ratio: number }>;
  habits: Array<{ habit: Habit; met: number; expected: number }>;
  time: Array<{ id: Id | null; label: string; color: string | null; ms: number }>;
  totalMs: number;
  goals: Array<{ goal: Goal; ratio: number | null; checkIns: GoalCheckIn[] }>;
  mood: number | null;
  energy: number | null;
  entries: number;
  /** Phase 6: filled in by the store from learning, finance and people. */
  learning?: { studyMs: number; finished: string[] };
  money?: { income: number; spending: number; currency: string; formatted: { income: string; spending: string } } | null;
  people?: { interactions: number; names: string[] };
}

export interface ReviewInput {
  tasks: Iterable<Task>;
  projects: Iterable<Project>;
  milestones: Iterable<Milestone>;
  habits: Iterable<Habit>;
  habitLogs: Iterable<HabitLog>;
  timeEntries: Iterable<TimeEntry>;
  goals: Iterable<Goal>;
  pages: Iterable<Page>;
  projectRatio: (projectId: Id) => number;
  goalRatio: (goalId: Id) => number | null;
}

export function buildReview(input: ReviewInput, from: LocalDate, to: LocalDate, todayDate: LocalDate, now = Date.now()): ReviewSummary {
  const t0 = parseLocalDate(from).getTime();
  const t1 = parseLocalDate(addDays(to, 1)).getTime();
  const inRange = (ts: number | null | undefined) => ts != null && ts >= t0 && ts < t1;

  const completedTasks: Task[] = [];
  let createdTasks = 0;
  const doneByProject = new Map<Id, number>();
  for (const t of input.tasks) {
    if (t.deletedAt) continue;
    if (inRange(t.createdAt)) createdTasks++;
    if (t.status === "done" && inRange(t.completedAt)) {
      completedTasks.push(t);
      if (t.projectId) doneByProject.set(t.projectId, (doneByProject.get(t.projectId) ?? 0) + 1);
    }
  }
  completedTasks.sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));

  const milestones = [...input.milestones].filter((m) => !m.deletedAt && inRange(m.completedAt));
  const projectsById = new Map<Id, Project>();
  for (const p of input.projects) if (!p.deletedAt) projectsById.set(p.id, p);
  const projects = [...projectsById.values()]
    .filter((p) => doneByProject.has(p.id) || p.status === "active")
    .map((p) => ({ project: p, completed: doneByProject.get(p.id) ?? 0, ratio: input.projectRatio(p.id) }))
    .sort((a, b) => b.completed - a.completed || a.project.name.localeCompare(b.project.name));

  // Habits: met vs expected days within the period (up to today).
  const end = to < todayDate ? to : todayDate;
  const logsBy = new Map<Id, Map<LocalDate, number>>();
  for (const l of input.habitLogs) {
    if (l.deletedAt) continue;
    (logsBy.get(l.habitId) ?? logsBy.set(l.habitId, new Map()).get(l.habitId)!).set(l.date, l.value);
  }
  const habits: ReviewSummary["habits"] = [];
  for (const h of input.habits) {
    if (h.deletedAt || h.archivedAt) continue;
    const logs = logsBy.get(h.id) ?? new Map<LocalDate, number>();
    const first = firstDay(h, logs);
    let met = 0;
    let scheduled = 0;
    for (let d = from; d <= end; d = addDays(d, 1)) {
      if (!isScheduled(h, d, first)) continue;
      scheduled++;
      if (isMet(h, logs.get(d))) met++;
    }
    const expected = h.schedule.type === "weekly" ? Math.max(1, Math.round((h.schedule.times * scheduled) / 7)) : scheduled;
    if (scheduled) habits.push({ habit: h, met, expected });
  }

  // Time: clip entries to the period, grouped by project.
  const byProject = new Map<string, number>();
  let totalMs = 0;
  for (const e of input.timeEntries) {
    if (e.deletedAt) continue;
    const s = Math.max(e.start, t0);
    const f = Math.min(e.end ?? now, t1);
    if (f <= s) continue;
    const key = e.projectId ?? "";
    byProject.set(key, (byProject.get(key) ?? 0) + (f - s));
    totalMs += f - s;
  }
  const time = [...byProject.entries()]
    .map(([id, ms]) => {
      const p = id ? projectsById.get(id) : undefined;
      return { id: id || null, label: p?.name ?? (id ? "Deleted project" : "No project"), color: p?.color ?? null, ms };
    })
    .sort((a, b) => b.ms - a.ms);

  const goals: ReviewSummary["goals"] = [];
  for (const g of input.goals) {
    if (g.deletedAt || g.archivedAt || g.status === "dropped") continue;
    const checkIns = g.checkIns.filter((c) => inRange(c.at));
    if (g.status !== "active" && !checkIns.length) continue;
    goals.push({ goal: g, ratio: input.goalRatio(g.id), checkIns });
  }
  goals.sort((a, b) => b.checkIns.length - a.checkIns.length || a.goal.sortKey - b.goal.sortKey);

  let moodSum = 0, moodN = 0, energySum = 0, energyN = 0, entries = 0;
  for (const p of input.pages) {
    if (p.deletedAt) continue;
    const date = p.journalDate ?? p.dailyDate;
    if (!date || date < from || date > to) continue;
    if (p.journalKind || p.dailyDate) entries++;
    if (p.mood) (moodSum += p.mood), moodN++;
    if (p.energy) (energySum += p.energy), energyN++;
  }

  return {
    from, to, completedTasks, createdTasks, milestones, projects, habits, time, totalMs, goals,
    mood: moodN ? moodSum / moodN : null, energy: energyN ? energySum / energyN : null, entries,
  };
}

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const hours = (ms: number) => `${(ms / 3_600_000).toFixed(1)} h`;
const para = (text: string): DocNode => ({ type: "paragraph", content: text ? [{ type: "text", text }] : undefined });
const list = (items: string[]): DocNode => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [para(t)] })) });

/** A plain-text snapshot of the summary, for inserting into the review page. */
export function reviewToDoc(s: ReviewSummary): DocNode[] {
  const out: DocNode[] = [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Summary" }] }];
  out.push(para(`${s.completedTasks.length} tasks completed · ${s.createdTasks} created · ${hours(s.totalMs)} tracked`));
  if (s.completedTasks.length) out.push(list(s.completedTasks.slice(0, 30).map((t) => t.title || "Untitled task")));
  if (s.milestones.length) out.push(para("Milestones reached"), list(s.milestones.map((m) => m.name)));
  if (s.projects.length) out.push(para("Projects"), list(s.projects.map((p) => `${p.project.name}: ${p.completed} done, ${pct(p.ratio)} overall`)));
  if (s.habits.length) out.push(para("Habits"), list(s.habits.map((h) => `${h.habit.name}: ${h.met}/${h.expected}`)));
  if (s.time.length) out.push(para("Time"), list(s.time.map((t) => `${t.label}: ${hours(t.ms)}`)));
  if (s.learning && (s.learning.studyMs || s.learning.finished.length)) {
    out.push(para("Learning"), list([`${hours(s.learning.studyMs)} studied`, ...s.learning.finished.map((f) => `Finished ${f}`)]));
  }
  if (s.money) out.push(para(`Money: ${s.money.formatted.income} in · ${s.money.formatted.spending} out`));
  if (s.people?.interactions) out.push(para(`People: ${s.people.interactions} conversations${s.people.names.length ? ` (${s.people.names.slice(0, 8).join(", ")})` : ""}`));
  if (s.goals.length) {
    out.push(para("Goals"), list(s.goals.map((g) => {
      const notes = g.checkIns.map((c) => c.note).filter(Boolean).join("; ");
      const metric = g.goal.metric ? ` (${pct(metricRatio(g.goal.metric))} of target)` : "";
      return `${g.goal.name}: ${pct(g.ratio)}${metric}${notes ? ` — ${notes}` : ""}`;
    })));
  }
  return out;
}
