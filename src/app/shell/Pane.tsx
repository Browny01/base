import { createContext, lazy, Suspense, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronRight, PanelRight } from "lucide-react";
import { IconButton } from "@/design/ui";
import { currentRoute, focusPane, navigate, toggleInspector, useUi, type Pane as PaneId } from "@/state/ui";
import { useData } from "@/data/store";
import { routeKey, type Route } from "../routes";
import { useRouteMeta } from "../routeMeta";
import { HomeView } from "@/modules/home/Home";
import { TasksView } from "@/modules/tasks/Tasks";
import { InboxView } from "@/modules/inbox/Inbox";

// Heavier or less frequently used views are split into their own chunks.
const SettingsView = lazy(() => import("@/modules/settings/Settings"));
const PageView = lazy(() => import("@/modules/pages/PageView"));
const PagesListView = lazy(() => import("@/modules/pages/PagesList"));
const PlannedView = lazy(() => import("@/modules/planned/Planned"));

interface PaneCtx {
  pane: PaneId;
  focused: boolean;
  route: Route;
}
const Ctx = createContext<PaneCtx>({ pane: "primary", focused: true, route: { kind: "home" } });
export const usePane = () => useContext(Ctx);

/** Scroll positions per tab+route, kept for the session. */
const scrollMemory = new Map<string, number>();

export function Pane({ pane, tabId }: { pane: PaneId; tabId: string }) {
  const tab = useUi((s) => s.tabs.find((t) => t.id === tabId));
  const focused = useUi((s) => s.focusedPane === pane);
  if (!tab) return null;
  const route = currentRoute(tab);
  const key = `${tabId}|${routeKey(route)}`;
  return (
    <Ctx.Provider value={{ pane, focused, route }}>
      <section
        className="pane"
        data-focused={focused}
        aria-label={pane === "primary" ? "Main pane" : "Secondary pane"}
        onPointerDownCapture={() => focusPane(pane)}
        onFocusCapture={() => focusPane(pane)}
      >
        <Suspense fallback={null}>
          <RouteView key={key} route={route} scrollKey={key} />
        </Suspense>
      </section>
    </Ctx.Provider>
  );
}

function RouteView({ route, scrollKey }: { route: Route; scrollKey: string }) {
  switch (route.kind) {
    case "home":
      return <HomeView scrollKey={scrollKey} />;
    case "inbox":
      return <InboxView scrollKey={scrollKey} />;
    case "tasks":
      return <TasksView view={route.view} scrollKey={scrollKey} />;
    case "pages":
      return <PagesListView scrollKey={scrollKey} />;
    case "page":
      return <PageView id={route.id} scrollKey={scrollKey} />;
    case "settings":
      return <SettingsView section={route.section} scrollKey={scrollKey} />;
    case "module":
      return <PlannedView id={route.id} scrollKey={scrollKey} />;
  }
}

/** Scroll container that restores its position when the user returns to a view. */
export function PaneBody({
  scrollKey,
  children,
  className,
  bodyRef,
}: {
  scrollKey: string;
  children: ReactNode;
  className?: string;
  bodyRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const local = useRef<HTMLDivElement>(null);
  const ref = bodyRef ?? local;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const y = scrollMemory.get(scrollKey);
    if (y) el.scrollTop = y;
    return () => {
      scrollMemory.set(scrollKey, el.scrollTop);
    };
  }, [scrollKey, ref]);
  return (
    <div ref={ref} className={className ? `pane-body ${className}` : "pane-body"}>
      {children}
    </div>
  );
}

/** Breadcrumbs + contextual toolbar. Each view supplies its own actions. */
export function PaneHeader({ actions, title }: { actions?: ReactNode; title?: ReactNode }) {
  const { route } = usePane();
  const meta = useRouteMeta(route);
  const ws = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  return (
    <header className="pane-header">
      <nav className="crumbs" aria-label="Breadcrumb">
        <button className="crumb crumb-ws" onClick={() => navigate({ kind: "home" })}>
          <span className="ws-mark" style={{ background: ws?.color, width: 14, height: 14, fontSize: 9 }}>{ws?.name.slice(0, 1).toUpperCase()}</span>
          {ws?.name}
        </button>
        {meta.parents.map((p, i) => (
          <span key={i} style={{ display: "contents" }}>
            <ChevronRight className="crumb-sep" strokeWidth={2} />
            {p.route ? (
              <button className="crumb" onClick={() => navigate(p.route!)}>{p.title}</button>
            ) : (
              <span className="crumb">{p.title}</span>
            )}
          </span>
        ))}
        <ChevronRight className="crumb-sep" strokeWidth={2} />
        <span className="crumb truncate" aria-current="page">{title ?? meta.title}</span>
      </nav>
      <div className="pane-actions">
        {actions}
        {actions && <span className="divider" />}
        <IconButton icon={PanelRight} label="Inspector" shortcut="inspector" aria-pressed={inspectorOpen} onClick={toggleInspector} />
      </div>
    </header>
  );
}
