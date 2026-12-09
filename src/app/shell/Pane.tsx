import { WorkspaceMark } from "./WorkspaceMark";
import { Component, createContext, lazy, Suspense, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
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
const MemoryView = lazy(() => import("@/modules/memory/MemoryView"));
const SettingsView = lazy(() => import("@/modules/settings/Settings"));
const PageView = lazy(() => import("@/modules/pages/PageView"));
const PagesListView = lazy(() => import("@/modules/pages/PagesList"));
const PlannedView = lazy(() => import("@/modules/planned/Planned"));
const TrashView = lazy(() => import("@/modules/trash/Trash"));
const TagView = lazy(() => import("@/modules/pages/TagView"));
const DailyView = lazy(() => import("@/modules/pages/DailyView"));
const GraphView = lazy(() => import("@/modules/graph/GraphView"));
const ProjectsView = lazy(() => import("@/modules/projects/ProjectsList"));
const ProjectView = lazy(() => import("@/modules/projects/ProjectView"));
const CalendarView = lazy(() => import("@/modules/calendar/CalendarView"));
const PlannerView = lazy(() => import("@/modules/planner/Planner"));
const GoalsView = lazy(() => import("@/modules/goals/GoalsView"));
const GoalView = lazy(() => import("@/modules/goals/GoalView"));
const HabitsView = lazy(() => import("@/modules/habits/HabitsView"));
const HabitView = lazy(() => import("@/modules/habits/HabitView"));
const JournalView = lazy(() => import("@/modules/journal/JournalView"));
const DatabasesView = lazy(() => import("@/modules/databases/DatabasesList"));
const DatabaseView = lazy(() => import("@/modules/databases/DatabaseView"));
const RecordView = lazy(() => import("@/modules/databases/RecordView"));
const PeopleView = lazy(() => import("@/modules/people/PeopleView"));
const PersonView = lazy(() => import("@/modules/people/PersonView"));
const LearningView = lazy(() => import("@/modules/learning/LearningView"));
const SkillView = lazy(() => import("@/modules/learning/SkillView"));
const FinanceView = lazy(() => import("@/modules/finance/FinanceView"));
const ResourcesView = lazy(() => import("@/modules/resources/ResourcesView"));
const ResourceView = lazy(() => import("@/modules/resources/ResourceView"));
const InsightsView = lazy(() => import("@/modules/insights/InsightsView"));
const AgentsView = lazy(() => import("@/modules/agents/AgentsView"));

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
        <ViewErrorBoundary key={key}>
          <Suspense fallback={null}>
            <RouteView route={route} scrollKey={key} />
          </Suspense>
        </ViewErrorBoundary>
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
    case "memory":
      return <MemoryView scrollKey={scrollKey} record={route.record} />;
    case "settings":
      return <SettingsView section={route.section} scrollKey={scrollKey} />;
    case "module":
      return <PlannedView id={route.id} scrollKey={scrollKey} />;
    case "trash":
      return <TrashView scrollKey={scrollKey} />;
    case "tag":
      return <TagView id={route.id} scrollKey={scrollKey} />;
    case "daily":
      return <DailyView date={route.date} scrollKey={scrollKey} />;
    case "graph":
      return <GraphView />;
    case "projects":
      return <ProjectsView scrollKey={scrollKey} />;
    case "project":
      return <ProjectView id={route.id} tab={route.tab ?? "overview"} scrollKey={scrollKey} />;
    case "calendar":
      return <CalendarView view={route.view ?? "week"} date={route.date} />;
    case "planner":
      return <PlannerView view={route.view ?? "day"} date={route.date} scrollKey={scrollKey} />;
    case "goals":
      return <GoalsView view={route.view ?? "tree"} scrollKey={scrollKey} />;
    case "goal":
      return <GoalView id={route.id} scrollKey={scrollKey} />;
    case "habits":
      return <HabitsView view={route.view ?? "today"} scrollKey={scrollKey} />;
    case "habit":
      return <HabitView id={route.id} scrollKey={scrollKey} />;
    case "journal":
      return <JournalView filter={route.filter ?? "all"} scrollKey={scrollKey} />;
    case "databases":
      return <DatabasesView scrollKey={scrollKey} />;
    case "database":
      return <DatabaseView id={route.id} viewId={route.viewId} scrollKey={scrollKey} />;
    case "record":
      return <RecordView id={route.id} scrollKey={scrollKey} />;
    case "people":
      return <PeopleView view={route.view ?? "people"} scrollKey={scrollKey} />;
    case "person":
      return <PersonView id={route.id} scrollKey={scrollKey} />;
    case "learning":
      return <LearningView view={route.view ?? "dashboard"} scrollKey={scrollKey} />;
    case "skill":
      return <SkillView id={route.id} scrollKey={scrollKey} />;
    case "finance":
      return <FinanceView view={route.view ?? "overview"} accountId={route.accountId} scrollKey={scrollKey} />;
    case "resources":
      return <ResourcesView collection={route.collection} scrollKey={scrollKey} />;
    case "resource":
      return <ResourceView id={route.id} scrollKey={scrollKey} />;
    case "insights":
      return <InsightsView period={route.period ?? "week"} date={route.date} scrollKey={scrollKey} />;
    case "agents":
      return <AgentsView scrollKey={scrollKey} />;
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
          <WorkspaceMark workspace={ws} small />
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

/** Contains a crash to the one view; the shell, other pane and data stay usable. */
class ViewErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error("[base] view crashed", error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty" role="alert">
        <div className="empty-title">This view hit an error</div>
        <div className="empty-text">Your data is safe. Navigate elsewhere or try again.</div>
        <div className="empty-text mono faint">{this.state.error.message}</div>
        <div className="empty-actions">
          <button className="btn btn-secondary" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      </div>
    );
  }
}
