import type { LucideIcon } from "lucide-react";
import { FileText, Hash, Settings, Trash2 } from "lucide-react";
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
    case "module": {
      const m = moduleById(route.id) ?? MODULES[0]!;
      return { title: m.label, icon: m.icon, parents: [] };
    }
  }
}

/** Subscribes only to the page title it needs, so tabs don't re-render on every edit. */
export function useRouteMeta(route: Route): RouteMeta {
  const title = useData((s) =>
    route.kind === "page" ? s.tables.pages.get(route.id)?.title : route.kind === "tag" ? s.tables.tags.get(route.id)?.name : undefined,
  );
  return routeMeta(route, () => title);
}
