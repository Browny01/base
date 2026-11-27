import type { LucideIcon } from "lucide-react";
import { BookOpenText, Calendar, CalendarCheck, Database, FileText, Rows3, FolderKanban, Hash, NotebookPen, Repeat, Settings, Target, Trash2, Waypoints } from "lucide-react";
import { formatLongDate, parseLocalDate, today } from "@/domain/dates";
import { useData } from "@/data/store";
import { recordTitle } from "@/domain/database";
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
  if (key.startsWith("goal:")) return tables.goals.get(key.slice(5))?.name;
  if (key.startsWith("habit:")) return tables.habits.get(key.slice(6))?.name;
  if (key.startsWith("collection:")) return tables.collections.get(key.slice(11))?.name;
  if (key.startsWith("record:")) return recordName(key.slice(7));
  return tables.pages.get(key)?.title;
}

function recordName(id: string): string | undefined {
  const { tables } = useData.getState();
  const r = tables.dbRecords.get(id);
  const c = r && tables.collections.get(r.collectionId);
  return r && c ? recordTitle(c, r) : undefined;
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
    case "page": {
      const p = useData.getState().tables.pages.get(route.id);
      if (p?.recordId) return routeMeta({ kind: "record", id: p.recordId }, (k) => (k.startsWith("record:") ? getPageTitle(route.id) : storeTitleOf(k)));
      const journal = !!(p?.journalKind || p?.dailyDate);
      return {
        title: pageTitle(getPageTitle(route.id)),
        icon: journal ? BookOpenText : FileText,
        parents: [journal ? { title: "Journal", route: { kind: "journal" } } : { title: "Pages", route: { kind: "pages" } }],
      };
    }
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
    case "goals":
      return { title: route.view === "roadmap" ? "Life roadmap" : "Goals", icon: Target, parents: route.view === "roadmap" ? [{ title: "Goals", route: { kind: "goals" } }] : [] };
    case "goal":
      return { title: getPageTitle(`goal:${route.id}`) ?? "Goal", icon: Target, parents: [{ title: "Goals", route: { kind: "goals" } }] };
    case "habits":
      return { title: route.view === "routines" ? "Routines" : "Habits", icon: Repeat, parents: [] };
    case "habit":
      return { title: getPageTitle(`habit:${route.id}`) ?? "Habit", icon: Repeat, parents: [{ title: "Habits", route: { kind: "habits", view: "all" } }] };
    case "journal":
      return { title: "Journal", icon: BookOpenText, parents: [] };
    case "databases":
      return { title: "Databases", icon: Database, parents: [] };
    case "database":
      return { title: getPageTitle(`collection:${route.id}`) ?? "Database", icon: Database, parents: [{ title: "Databases", route: { kind: "databases" } }] };
    case "record": {
      const { tables } = useData.getState();
      const c = tables.collections.get(tables.dbRecords.get(route.id)?.collectionId ?? "");
      return {
        title: pageTitle(getPageTitle(`record:${route.id}`)),
        icon: Rows3,
        parents: [{ title: "Databases", route: { kind: "databases" } }, ...(c ? [{ title: c.name, route: { kind: "database" as const, id: c.id } }] : [])],
      };
    }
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
          : route.kind === "goal"
            ? s.tables.goals.get(route.id)?.name
            : route.kind === "habit"
              ? s.tables.habits.get(route.id)?.name
              : route.kind === "database"
                ? s.tables.collections.get(route.id)?.name
                : route.kind === "record"
                  ? recordTitleFrom(s.tables, route.id)
                  : undefined,
  );
  return routeMeta(route, () => title);
}

function recordTitleFrom(tables: ReturnType<typeof useData.getState>["tables"], id: string): string | undefined {
  const r = tables.dbRecords.get(id);
  const c = r && tables.collections.get(r.collectionId);
  return r && c ? recordTitle(c, r) : undefined;
}
