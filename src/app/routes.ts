import type { Id } from "@/domain/types";

export type ProjectTab = "overview" | "tasks" | "docs" | "timeline";
export type CalendarView = "day" | "week" | "month";
export type PlannerView = "day" | "week" | "year";
export type GoalsView = "tree" | "roadmap";
export type HabitsView = "today" | "all" | "routines";
export type JournalFilter = "all" | "entries" | "reviews";
export type PeopleView = "people" | "organisations" | "followups" | "pipeline";
export type LearningView = "dashboard" | "skills" | "library";
export type FinanceView = "overview" | "transactions" | "budgets" | "recurring" | "accounts";
export type InsightPeriodRoute = "day" | "week" | "month" | "quarter" | "year";
export type TaskView = "today" | "upcoming" | "anytime" | "someday" | "logbook" | "matrix";

export type Route =
  | { kind: "home" }
  | { kind: "inbox" }
  | { kind: "tasks"; view: TaskView }
  | { kind: "pages" }
  | { kind: "page"; id: Id }
  | { kind: "settings"; section?: string }
  | { kind: "trash" }
  | { kind: "tag"; id: Id }
  | { kind: "daily"; date?: string }
  | { kind: "graph" }
  | { kind: "projects" }
  | { kind: "project"; id: Id; tab?: ProjectTab }
  | { kind: "calendar"; view?: CalendarView; date?: string }
  | { kind: "planner"; view?: PlannerView; date?: string }
  | { kind: "goals"; view?: GoalsView }
  | { kind: "goal"; id: Id }
  | { kind: "habits"; view?: HabitsView }
  | { kind: "habit"; id: Id }
  | { kind: "journal"; filter?: JournalFilter }
  | { kind: "databases" }
  | { kind: "database"; id: Id; viewId?: Id }
  | { kind: "record"; id: Id }
  | { kind: "people"; view?: PeopleView }
  | { kind: "person"; id: Id }
  | { kind: "learning"; view?: LearningView }
  | { kind: "skill"; id: Id }
  | { kind: "finance"; view?: FinanceView; accountId?: Id }
  | { kind: "memory"; record?: string }
  | { kind: "resources"; collection?: string }
  | { kind: "resource"; id: Id }
  | { kind: "insights"; period?: InsightPeriodRoute; date?: string }
  | { kind: "agents" }
  | { kind: "module"; id: string };

export const routeKey = (r: Route): string => {
  switch (r.kind) {
    case "tasks":
      return `tasks:${r.view}`;
    case "page":
      return `page:${r.id}`;
    case "module":
      return `module:${r.id}`;
    case "tag":
      return `tag:${r.id}`;
    case "daily":
      return `daily:${r.date ?? "today"}`;
    case "project":
      return `project:${r.id}:${r.tab ?? "overview"}`;
    case "calendar":
      return `calendar:${r.view ?? "week"}:${r.date ?? "today"}`;
    case "planner":
      return `planner:${r.view ?? "day"}:${r.date ?? "today"}`;
    case "settings":
      return `settings:${r.section ?? "appearance"}`;
    case "goals":
      return `goals:${r.view ?? "tree"}`;
    case "goal":
      return `goal:${r.id}`;
    case "habits":
      return `habits:${r.view ?? "today"}`;
    case "habit":
      return `habit:${r.id}`;
    case "journal":
      return `journal:${r.filter ?? "all"}`;
    case "database":
      return `database:${r.id}:${r.viewId ?? ""}`;
    case "record":
      return `record:${r.id}`;
    case "people":
      return `people:${r.view ?? "people"}`;
    case "person":
      return `person:${r.id}`;
    case "learning":
      return `learning:${r.view ?? "dashboard"}`;
    case "skill":
      return `skill:${r.id}`;
    case "finance":
      return `finance:${r.view ?? "overview"}:${r.accountId ?? ""}`;
    case "memory":
      return `memory:${r.record ?? ""}`;
    case "resources":
      return `resources:${r.collection ?? ""}`;
    case "resource":
      return `resource:${r.id}`;
    case "insights":
      return `insights:${r.period ?? "week"}:${r.date ?? "today"}`;
    default:
      return r.kind;
  }
};

export const sameRoute = (a: Route, b: Route) => routeKey(a) === routeKey(b);

export const TASK_VIEWS: Array<{ id: TaskView; label: string }> = [
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "anytime", label: "Anytime" },
  { id: "someday", label: "Someday" },
  { id: "logbook", label: "Logbook" },
  { id: "matrix", label: "Matrix" },
];
