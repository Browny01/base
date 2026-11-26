import type { LucideIcon } from "lucide-react";
import { Calendar, CalendarCheck, FileText, FolderKanban, Hash, NotebookPen, Settings, Trash2, Waypoints } from "lucide-react";
import { formatLongDate, parseLocalDate, today } from "@/domain/dates";
import { useData } from "@/data/store";
import { MODULES, PRIMARY_NAV, moduleById } from "./modules";
import { TASK_VIEWS, type Route } from "./routes";

export interface RouteMeta {
  title: string;
  icon: LucideIcon;
  /** Parent crumbs, excluding the workspace. */
  parents: Array<{ title: string; route?: Route }>;
}

export const pageTitle = (t: string | undefined) => (t && t.trim()) || "Untitled";

/** Title lookup for routeMeta: page ids, `tag:<id>` and `project:<id>`. */
export function storeTitleOf(key: string): string | undefined {
  const { tables } = useData.getState();
  if (key.startsWith("tag:")) return tables.tags.get(key.slice(4))?.name;
  if (key.startsWith("project:")) return tables.projects.get(key.slice(8))?.name;
  return tables.pages.get(key)?.title;
}

export function routeMeta(route: Route, getPageTitle: (id: string) => string | undefined): RouteMeta {
  switch (route.kind) {
    case "home":
      return { title: "Home", icon: PRIMARY_NAV[0]!.icon, parents: [] };
    case "inbox":
      return { title: "Inbox", icon: PRIMARY_NAV[1]!.icon, parents: [] };
    case "tasks":
      return {
        title: TASK_VIEWS.find((v) => v.id === route.view)?.label ?? "Tasks",
        icon: PRIMARY_NAV[2]!.icon,
        parents: [{ title: "My tasks", route: { kind: "tasks", view: "today" } }],
      };
    case "pages":
      return { title: "Pages", icon: FileText, parents: [] };
    case "page":
      return { title: pageTitle(getPageTitle(route.id)), icon: FileText, parents: [{ title: "Pages", route: { kind: "pages" } }] };
    case "settings":
      return { title: "Settings", icon: Settings, parents: [] };
    case "trash":
      return { title: "Trash", icon: Trash2, parents: [] };
    case "tag":
      return { title: `#${getPageTitle(`tag:${route.id}`) ?? "tag"}`, icon: Hash, parents: [{ title: "Tags" }] };
    case "daily":
      return { title: formatLongDate(parseLocalDate(route.date ?? today())), icon: NotebookPen, parents: [{ title: "Daily notes" }] };
    case "graph":
      return { title: "Graph", icon: Waypoints, parents: [] };
    case "projects":
      return { title: "Projects", icon: FolderKanban, parents: [] };
    case "project":
      return { title: getPageTitle(`project:${route.id}`) ?? "Project", icon: FolderKanban, parents: [{ title: "Projects", route: { kind: "projects" } }] };
    case "calendar":
      return { title: "Calendar", icon: Calendar, parents: [] };
    case "planner":
      return { title: "Planner", icon: CalendarCheck, parents: [] };
    case "module": {
      const m = moduleById(route.id) ?? MODULES[0]!;
      return { title: m.label, icon: m.icon, parents: [] };
    }
  }
}

/** Subscribes only to the page title it needs, so tabs don't re-render on every edit. */
export function useRouteMeta(route: Route): RouteMeta {
  const title = useData((s) =>
    route.kind === "page"
      ? s.tables.pages.get(route.id)?.title
      : route.kind === "tag"
        ? s.tables.tags.get(route.id)?.name
        : route.kind === "project"
          ? s.tables.projects.get(route.id)?.name
          : undefined,
  );
  return routeMeta(route, () => title);
}
