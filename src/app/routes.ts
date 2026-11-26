import type { Id } from "@/domain/types";

export type TaskView = "today" | "upcoming" | "anytime" | "someday" | "logbook";

export type Route =
  | { kind: "home" }
  | { kind: "inbox" }
  | { kind: "tasks"; view: TaskView }
  | { kind: "pages" }
  | { kind: "page"; id: Id }
  | { kind: "settings"; section?: string }
  | { kind: "trash" }
  | { kind: "tag"; id: Id }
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
    case "settings":
      return `settings:${r.section ?? "appearance"}`;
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
];
