import { beforeEach, describe, expect, it } from "vitest";
import { habitStats, isScheduled, nextTapValue, describeSchedule } from "@/domain/habits";
import { goalProgress, metricRatio, isDescendant, type GoalContext } from "@/domain/goals";
import { periodOf, periodLabel, previousPeriod, promptFor, journalTemplate } from "@/domain/journal";
import { addDays, today } from "@/domain/dates";
import { MemoryAdapter } from "@/data/memory";
import {
  initData, useData, createGoal, checkInGoal, deleteGoal, goalIndex, createProject, createTask, toggleTaskDone, patchRecord, undo,
  createHabit, tapHabit, setHabitValue, habitStatsIndex, habitLogIndex, createRoutine, completeRoutine, createJournalEntry,
  findJournalEntry, reviewSummary, exportWorkspaceJson, importBackupJson, switchWorkspace, startTimer, stopTimer, getRecord,
} from "@/data/store";
import type { Goal, Habit } from "@/domain/types";

const habit = (p: Partial<Habit> = {}): Habit => ({
  id: "h", workspaceId: "w", createdAt: new Date(2026, 10, 1).getTime(), updatedAt: 0, deletedAt: null,
  name: "Read", notes: "", kind: "boolean", target: 1, unit: "", schedule: { type: "daily" }, restDays: 0,
  category: "", color: "#000", goalId: null, reminderTime: null, pausedAt: null, archivedAt: null, sortKey: 0, ...p,
});
const logsOf = (dates: string[], v = 1) => new Map(dates.map((d) => [d, v]));
const range = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

describe("habit statistics", () => {
  const T = "2026-11-26"; // Thursday

  it("counts a daily streak; today in progress doesn't break it", () => {
    const s = habitStats(habit(), logsOf(range("2026-11-20", 6)), T); // 20..25
    expect(s.streak).toBe(6);
    expect(s.dueToday).toBe(true);
    expect(s.doneToday).toBe(false);
    const s2 = habitStats(habit(), logsOf(range("2026-11-20", 7)), T);
    expect(s2.streak).toBe(7);
    expect(s2.doneToday).toBe(true);
  });

  it("breaks on a miss, keeps the best streak, and forgives rest days per week", () => {
    const dates = [...range("2026-11-02", 10), ...range("2026-11-16", 10)]; // gap on 12..15
    const s = habitStats(habit(), logsOf(dates), T);
    expect(s.best).toBe(10);
    expect(s.streak).toBe(10);
    // One missed day per week allowed: 2026-11-19 (Thu) missed only.
    const withGap = range("2026-11-16", 10).filter((d) => d !== "2026-11-19");
    expect(habitStats(habit(), logsOf(withGap), T).streak).toBe(6); // 20–25 Nov
    expect(habitStats(habit({ restDays: 1 }), logsOf(withGap), T).streak).toBe(9);
  });

  it("only counts scheduled weekdays", () => {
    const h = habit({ schedule: { type: "weekdays", days: [1, 3, 5] } }); // Mon, Wed, Fri
    expect(isScheduled(h, "2026-11-24")).toBe(false); // Tue
    const s = habitStats(h, logsOf(["2026-11-16", "2026-11-18", "2026-11-20", "2026-11-23", "2026-11-25"]), T);
    expect(s.streak).toBe(5);
    expect(s.dueToday).toBe(false); // Thursday isn't scheduled
    expect(describeSchedule(h.schedule)).toBe("Mon, Wed, Fri");
  });

  it("counts weekly targets in weeks", () => {
    const h = habit({ schedule: { type: "weekly", times: 3 } });
    const logs = logsOf(["2026-11-09", "2026-11-10", "2026-11-12", "2026-11-16", "2026-11-18", "2026-11-20", "2026-11-23"]);
    const s = habitStats(h, logs, T);
    expect(s.unit).toBe("week");
    expect(s.streak).toBe(2); // two full weeks; this week (1 of 3) is in progress
    expect(s.weekCount).toBe(1);
    expect(s.dueToday).toBe(true);
  });

  it("treats quantities against the target and ignores paused days", () => {
    const h = habit({ kind: "count", target: 8 });
    expect(habitStats(h, logsOf(["2026-11-25"], 5), T).streak).toBe(0);
    expect(habitStats(h, logsOf(["2026-11-25"], 8), T).streak).toBe(1);
    expect(nextTapValue(h, 3)).toBe(4);
    expect(nextTapValue(h, 8)).toBe(0);
    expect(nextTapValue(habit({ kind: "duration", target: 20 }), 5)).toBe(20);
    const paused = habit({ pausedAt: new Date(2026, 10, 20).getTime() });
    const s = habitStats(paused, logsOf(range("2026-11-10", 10)), T);
    expect(s.streak).toBe(10);
    expect(s.dueToday).toBe(false);
  });

  it("counts back-filled days before the habit was created", () => {
    const h = habit({ createdAt: new Date(2026, 10, 25).getTime() });
    expect(habitStats(h, logsOf(range("2026-11-20", 6)), T).streak).toBe(6);
  });

  it("reports consistency over the last 30 days", () => {
    const h = habit({ createdAt: new Date(2026, 9, 1).getTime() });
    const dates = range("2026-10-28", 30).filter((_, i) => i % 2 === 0); // every other day, 15 of 30
    expect(habitStats(h, logsOf(dates), T).rate30).toBeCloseTo(15 / 29, 2);
  });
});

describe("goal progress", () => {
  const g = (p: Partial<Goal>): Goal => ({
    id: "x", workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, name: "", level: "year", status: "active", parentId: null,
    category: "", color: "", metric: null, keyResults: [], startDate: null, targetDate: null, motivation: "", pathways: "", notes: "",
    checkIns: [], archivedAt: null, sortKey: 0, ...p,
  });

  it("measures baseline to target, including decreasing targets", () => {
    expect(metricRatio({ baseline: 0, target: 10, current: 5 })).toBe(0.5);
    expect(metricRatio({ baseline: 90, target: 80, current: 85 })).toBe(0.5);
    expect(metricRatio({ baseline: 0, target: 10, current: 15 })).toBe(1);
  });

  it("rolls up key results, children and projects; achieved counts as done", () => {
    const parent = g({ id: "p" });
    const a = g({ id: "a", parentId: "p", keyResults: [{ id: "k", name: "", baseline: 0, target: 4, current: 1, unit: "" }] });
    const b = g({ id: "b", parentId: "p", status: "achieved" });
    const c = g({ id: "c", parentId: "p", status: "dropped" });
    const goals = new Map([parent, a, b, c].map((x) => [x.id, x]));
    const ctx: GoalContext = { goals, childrenOf: new Map([["p", [a, b, c]]]), projectRatios: (id) => (id === "p" ? [0.5] : []) };
    expect(goalProgress("a", ctx)).toBe(0.25);
    expect(goalProgress("p", ctx)).toBeCloseTo((0.25 + 1 + 0.5) / 3);
    expect(goalProgress("c", { ...ctx, childrenOf: new Map() })).toBeNull();
    expect(isDescendant(goals, "p", "a")).toBe(true);
    expect(isDescendant(goals, "a", "p")).toBe(false);
  });
});

describe("journal periods and prompts", () => {
  it("computes review periods", () => {
    expect(periodOf("weekly", "2026-11-26")).toEqual({ from: "2026-11-23", to: "2026-11-29" });
    expect(periodOf("monthly", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodOf("quarterly", "2026-11-26")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodOf("yearly", "2026-11-26")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(previousPeriod("weekly", "2026-11-26")).toBe("2026-11-16");
    expect(previousPeriod("monthly", "2026-01-15")).toBe("2025-12-01");
    expect(periodLabel("quarterly", "2026-11-26")).toBe("Q4 2026");
  });

  it("keeps the same prompt all day and uses custom prompts", () => {
    expect(promptFor("2026-11-26")).toBe(promptFor("2026-11-26"));
    expect(promptFor("2026-11-26")).not.toBe(promptFor("2026-11-27"));
    expect(promptFor("2026-11-26", ["Only one"])).toBe("Only one");
    expect(journalTemplate("entry", "Q?").content?.[0]?.type).toBe("blockquote");
  });
});

describe("store: goals, habits, routines, journal, reviews", () => {
  beforeEach(async () => {
    await initData(new MemoryAdapter());
  });

  it("builds a goal hierarchy whose progress follows linked project tasks", () => {
    const vision = createGoal({ name: "Independent by 35", level: "vision" });
    const year = createGoal({ name: "Grow the studio", level: "year", parentId: vision.id });
    const p = createProject({ name: "New site", goalId: year.id });
    const t1 = createTask({ title: "Design", projectId: p.id });
    createTask({ title: "Build", projectId: p.id });
    expect(goalIndex().progress.get(year.id)).toBe(0);
    toggleTaskDone(t1.id);
    expect(goalIndex().progress.get(year.id)).toBe(0.5);
    expect(goalIndex().progress.get(vision.id)).toBe(0.5);
    expect(year.color).toBe(vision.color);
  });

  it("check-ins update the metric and keep history; delete lifts children and is undoable", () => {
    const g = createGoal({ name: "Run 1000 km", metric: { unit: "km", baseline: 0, target: 1000, current: 0 } });
    checkInGoal(g.id, 250, "Strong month");
    checkInGoal(g.id, null, "Injured, resting");
    const after = getRecord("goals", g.id)!;
    expect(after.metric!.current).toBe(250);
    expect(after.checkIns.map((c) => c.note)).toEqual(["Strong month", "Injured, resting"]);
    expect(goalIndex().progress.get(g.id)).toBe(0.25);

    const parent = createGoal({ name: "Parent", level: "long" });
    const child = createGoal({ name: "Child", parentId: parent.id });
    const proj = createProject({ name: "P", goalId: parent.id });
    deleteGoal(parent.id);
    expect(getRecord("goals", child.id)!.parentId).toBeNull();
    expect(getRecord("projects", proj.id)!.goalId).toBeNull();
    undo();
    expect(getRecord("goals", parent.id)!.deletedAt).toBeNull();
    expect(getRecord("goals", child.id)!.parentId).toBe(parent.id);
    expect(getRecord("projects", proj.id)!.goalId).toBe(parent.id);
  });

  it("logs habits by tapping, clears on a second tap, and caches stats", () => {
    const t = today();
    const h = createHabit({ name: "Meditate" });
    tapHabit(h.id, t);
    expect(habitStatsIndex().get(h.id)!.doneToday).toBe(true);
    tapHabit(h.id, addDays(t, -1));
    expect(habitStatsIndex().get(h.id)!.streak).toBe(2);
    tapHabit(h.id, t);
    expect(habitLogIndex().get(h.id)!.has(t)).toBe(false);
    undo();
    expect(habitLogIndex().get(h.id)!.get(t)!.value).toBe(1);
    const water = createHabit({ name: "Water", kind: "count", target: 3 });
    tapHabit(water.id, t);
    tapHabit(water.id, t);
    expect(habitStatsIndex().get(water.id)!.valueToday).toBe(2);
    setHabitValue(water.id, t, 3);
    expect(habitStatsIndex().get(water.id)!.doneToday).toBe(true);
  });

  it("timers for duration habits add their minutes to the day's log", () => {
    const h = createHabit({ name: "Practice", kind: "duration", target: 30, unit: "min" });
    const e = startTimer({ habitId: h.id });
    stopTimer(e.start + 20 * 60_000);
    expect(habitLogIndex().get(h.id)!.get(today())!.value).toBe(20);
  });

  it("completing a routine logs linked habits in one undo step", () => {
    const h = createHabit({ name: "Stretch" });
    const r = createRoutine({ name: "Morning", steps: [
      { id: "s1", title: "Water", minutes: 1, habitId: null },
      { id: "s2", title: "Stretch", minutes: 5, habitId: h.id },
    ] });
    completeRoutine(r.id, ["s1", "s2"]);
    expect(habitStatsIndex().get(h.id)!.doneToday).toBe(true);
    expect(getRecord("routines", r.id)!.completions).toEqual([today()]);
    undo();
    expect(habitStatsIndex().get(h.id)!.doneToday).toBe(false);
    expect(getRecord("routines", r.id)!.completions).toEqual([]);
  });

  it("creates journal entries and one review per period", () => {
    const e = createJournalEntry("gratitude");
    expect(e.journalKind).toBe("gratitude");
    expect(e.content).toContain("grateful");
    const w1 = createJournalEntry("weekly", "2026-11-24");
    const w2 = createJournalEntry("weekly", "2026-11-27");
    expect(w2.id).toBe(w1.id);
    expect(w1.journalDate).toBe("2026-11-23");
    expect(findJournalEntry("weekly", "2026-11-29")?.id).toBe(w1.id);
  });

  it("summarises a period from existing records", () => {
    const t = today();
    const p = createProject({ name: "Studio" });
    const task = createTask({ title: "Invoice client", projectId: p.id });
    toggleTaskDone(task.id);
    const h = createHabit({ name: "Walk" });
    tapHabit(h.id, t);
    const g = createGoal({ name: "Fitness" });
    checkInGoal(g.id, null, "Walking daily");
    const e = startTimer({ projectId: p.id });
    const midday = new Date(t + "T12:00:00").getTime();
    patchRecord("timeEntries", e.id, { start: midday });
    stopTimer(midday + 3_600_000);
    const daily = createJournalEntry("entry");
    patchRecord("pages", daily.id, { mood: 4 });
    const s = reviewSummary(addDays(t, -6), t);
    expect(s.completedTasks.map((x) => x.title)).toEqual(["Invoice client"]);
    expect(s.projects[0]!.completed).toBe(1);
    expect(s.habits[0]!.met).toBe(1);
    expect(s.time[0]!.label).toBe("Studio");
    expect(s.totalMs).toBe(3_600_000);
    expect(s.goals[0]!.checkIns).toHaveLength(1);
    expect(s.mood).toBe(4);
  });

  it("round-trips goals, habits, logs and routines through a backup with remapped ids", async () => {
    const goal = createGoal({ name: "G" });
    const h = createHabit({ name: "H", goalId: goal.id });
    tapHabit(h.id, today());
    createRoutine({ name: "R", steps: [{ id: "s", title: "Do", minutes: null, habitId: h.id }] });
    createProject({ name: "P", goalId: goal.id });
    const json = await exportWorkspaceJson();
    const [ws] = await importBackupJson(json, "test");
    await switchWorkspace(ws!.id);
    const tables = useData.getState().tables;
    const g2 = [...tables.goals.values()][0]!;
    const h2 = [...tables.habits.values()][0]!;
    expect(g2.id).not.toBe(goal.id);
    expect(h2.goalId).toBe(g2.id);
    expect([...tables.habitLogs.values()][0]!.habitId).toBe(h2.id);
    expect([...tables.routines.values()][0]!.steps[0]!.habitId).toBe(h2.id);
    expect([...tables.projects.values()][0]!.goalId).toBe(g2.id);
  });
});
