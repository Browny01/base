import type { LucideIcon } from "lucide-react";
import {
  ArrowLeft, ArrowRight, Columns2, Download, FilePlus, Focus, Inbox, Keyboard, Moon, PanelLeft, PanelRight,
  Plus, Settings, Sun, SunMoon, Undo2, Redo2, X, Zap, Trash2, Archive, NotebookPen, Waypoints, CalendarDays, FolderKanban, FileStack, Timer,
  Target, Repeat, ListChecks, BookOpenText, Database, Rows3, Users, GraduationCap, Wallet, Library, BarChart3, Receipt, Upload, Bot,
} from "lucide-react";
import {
  focusedTab, currentRoute, goBack, goForward, navigate, openTab, setAppearance, toggleFocusMode,
  toggleInspector, toggleSidebar, toggleSplit, closeTab, useUi,
} from "@/state/ui";
import { createBackup, createPage, createPageFromTemplate, createRecord, exportWorkspaceJson, redo, stopTimer, undo, useData } from "@/data/store";
import { BUILTIN_TEMPLATES } from "@/domain/templates";
import { toast } from "@/state/toasts";
import type { Route } from "./routes";
import { newEntry, openReview } from "@/modules/journal/journalActions";

/**
 * Application commands. One definition feeds the command palette, keyboard
 * shortcuts and menus, so behaviour never diverges between entry points.
 */
export interface Command {
  id: string;
  label: string;
  group: "Create" | "Navigate" | "Layout" | "Appearance" | "Data" | "General";
  icon: LucideIcon;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

export function openPalette(mode: "all" | "goto" = "all") {
  useUi.setState({ paletteOpen: mode });
}
export function openCapture() {
  useUi.setState({ captureOpen: true, paletteOpen: false });
}
export function openShortcuts() {
  useUi.setState({ shortcutsOpen: true, paletteOpen: false });
}

export function newPage(opts: { parentId?: string | null; newTab?: boolean } = {}) {
  const page = createPage({ parentId: opts.parentId ?? null });
  const route: Route = { kind: "page", id: page.id };
  if (opts.newTab) openTab(route);
  else navigate(route);
  return page;
}

/**
 * Context-aware "new" (⌘N / C). Views that can create inline listen for
 * `base:new` and call preventDefault(); otherwise we fall back to capture.
 */
export function newInContext() {
  const ev = new CustomEvent("base:new", { cancelable: true });
  const handled = !window.dispatchEvent(ev);
  if (handled) return;
  const route = currentRoute(focusedTab());
  if (route.kind === "pages" || route.kind === "page") newPage();
  else openCapture();
}

export function runUndo() {
  const label = undo();
  if (label) toast({ title: `Undid: ${label}`, action: { label: "Redo", run: runRedo }, duration: 3000 });
}
export function runRedo() {
  const label = redo();
  if (label) toast({ title: `Redid: ${label}`, duration: 2500 });
}

export async function downloadExport() {
  const ws = useData.getState().workspaces.find((w) => w.id === useData.getState().activeWorkspaceId);
  const blob = new Blob([await exportWorkspaceJson()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(ws?.name ?? "workspace").replace(/[^\w-]+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.base.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast({ title: "Workspace exported", description: a.download, tone: "success" });
}

/** Navigates, then asks the view to start its "new" composer. */
function newIn(route: Route) {
  navigate(route);
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
}

export function getCommands(): Command[] {
  return [
    { id: "capture", label: "Quick capture", group: "Create", icon: Zap, shortcut: "capture", keywords: "inbox note idea", run: openCapture },
    { id: "new-task", label: "New task", group: "Create", icon: Plus, keywords: "todo create", run: () => {
      navigate({ kind: "tasks", view: "today" });
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
    } },
    { id: "new-page", label: "New page", group: "Create", icon: FilePlus, shortcut: "new-page", keywords: "document note create", run: () => newPage() },
    { id: "go-inbox", label: "Go to Inbox", group: "Navigate", icon: Inbox, shortcut: "go-inbox", run: () => navigate({ kind: "inbox" }) },
    { id: "back", label: "Go back", group: "Navigate", icon: ArrowLeft, shortcut: "back", run: goBack },
    { id: "forward", label: "Go forward", group: "Navigate", icon: ArrowRight, shortcut: "forward", run: goForward },
    { id: "sidebar", label: "Toggle sidebar", group: "Layout", icon: PanelLeft, shortcut: "sidebar", run: toggleSidebar },
    { id: "inspector", label: "Toggle inspector", group: "Layout", icon: PanelRight, shortcut: "inspector", keywords: "details properties panel", run: toggleInspector },
    { id: "split", label: "Toggle split view", group: "Layout", icon: Columns2, shortcut: "split", keywords: "side by side pane", run: toggleSplit },
    { id: "focus-mode", label: "Toggle focus mode", group: "Layout", icon: Focus, shortcut: "focus-mode", keywords: "distraction free zen", run: toggleFocusMode },
    { id: "new-tab", label: "New tab", group: "Layout", icon: Plus, shortcut: "new-tab", run: () => openTab({ kind: "home" }) },
    { id: "close-tab", label: "Close tab", group: "Layout", icon: X, shortcut: "close-tab", run: () => closeTab(focusedTab().id) },
    { id: "theme-light", label: "Use light theme", group: "Appearance", icon: Sun, keywords: "appearance mode", run: () => setAppearance({ theme: "light" }) },
    { id: "theme-dark", label: "Use dark theme", group: "Appearance", icon: Moon, keywords: "appearance mode", run: () => setAppearance({ theme: "dark" }) },
    { id: "theme-system", label: "Use system theme", group: "Appearance", icon: SunMoon, keywords: "appearance mode auto", run: () => setAppearance({ theme: "system" }) },
    { id: "undo", label: "Undo", group: "General", icon: Undo2, shortcut: "undo", run: runUndo },
    { id: "redo", label: "Redo", group: "General", icon: Redo2, shortcut: "redo", run: runRedo },
    { id: "daily", label: "Open today's note", group: "Navigate", icon: NotebookPen, shortcut: "go-daily", keywords: "journal daily", run: () => navigate({ kind: "daily" }) },
    { id: "graph", label: "Open graph", group: "Navigate", icon: Waypoints, shortcut: "go-graph", keywords: "links network map", run: () => navigate({ kind: "graph" }) },
    { id: "calendar", label: "Open calendar", group: "Navigate", icon: CalendarDays, shortcut: "go-calendar", keywords: "schedule events week", run: () => navigate({ kind: "calendar" }) },
    { id: "projects", label: "Open projects", group: "Navigate", icon: FolderKanban, shortcut: "go-projects", run: () => navigate({ kind: "projects" }) },
    { id: "new-project", label: "New project", group: "Create", icon: FolderKanban, keywords: "create", run: () => {
      navigate({ kind: "projects" });
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
    } },
    { id: "new-event", label: "New event", group: "Create", icon: CalendarDays, keywords: "calendar meeting", run: () => {
      navigate({ kind: "calendar" });
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
    } },
    ...BUILTIN_TEMPLATES.map((t) => ({
      id: `tpl-${t.id}`, label: `New page: ${t.name}`, group: "Create" as const, icon: FileStack, keywords: `template ${t.description}`,
      run: () => navigate({ kind: "page", id: createPageFromTemplate(t.doc(), t.id === "daily" ? "" : t.name).id }),
    })),
    ...[...useData.getState().tables.pages.values()].filter((p) => p.isTemplate && !p.deletedAt).map((p) => ({
      id: `tpl-${p.id}`, label: `New page: ${p.title || "Untitled template"}`, group: "Create" as const, icon: FileStack, keywords: "template",
      run: () => navigate({ kind: "page", id: createPageFromTemplate(p.doc ?? { type: "doc", content: [] }).id }),
    })),
    { id: "goals", label: "Open goals", group: "Navigate", icon: Target, shortcut: "go-goals", keywords: "ambitions okr vision", run: () => navigate({ kind: "goals" }) },
    { id: "life-roadmap", label: "Open life roadmap", group: "Navigate", icon: Target, keywords: "goals years ambitions", run: () => navigate({ kind: "goals", view: "roadmap" }) },
    { id: "new-goal", label: "New goal", group: "Create", icon: Target, keywords: "create ambition", run: () => {
      navigate({ kind: "goals" });
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
    } },
    { id: "habits", label: "Open habits", group: "Navigate", icon: Repeat, shortcut: "go-habits", keywords: "streak tracker", run: () => navigate({ kind: "habits" }) },
    { id: "routines", label: "Open routines", group: "Navigate", icon: ListChecks, keywords: "morning evening checklist", run: () => navigate({ kind: "habits", view: "routines" }) },
    { id: "new-habit", label: "New habit", group: "Create", icon: Repeat, keywords: "create streak", run: () => {
      navigate({ kind: "habits" });
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
    } },
    { id: "journal", label: "Open journal", group: "Navigate", icon: BookOpenText, shortcut: "go-journal", keywords: "diary reflection mood", run: () => navigate({ kind: "journal" }) },
    { id: "new-entry", label: "New journal entry", group: "Create", icon: BookOpenText, keywords: "diary write reflection", run: () => newEntry() },
    { id: "weekly-review", label: "Weekly review", group: "Create", icon: BookOpenText, keywords: "reflect retrospective week", run: () => openReview("weekly") },
    { id: "monthly-review", label: "Monthly review", group: "Create", icon: BookOpenText, keywords: "reflect retrospective month", run: () => openReview("monthly") },
    { id: "databases", label: "Open databases", group: "Navigate", icon: Database, shortcut: "go-databases", keywords: "collections tables notion", run: () => navigate({ kind: "databases" }) },
    { id: "new-database", label: "New database", group: "Create", icon: Database, keywords: "create collection table", run: () => {
      navigate({ kind: "databases" });
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("base:new", { cancelable: true })));
    } },
    ...[...useData.getState().tables.collections.values()].filter((c) => !c.deletedAt).map((c) => ({
      id: `new-record-${c.id}`, label: `New record in ${c.name}`, group: "Create" as const, icon: Rows3, keywords: "add row entry",
      run: () => navigate({ kind: "record" as const, id: createRecord(c.id).id }),
    })),
    { id: "people", label: "Open people", group: "Navigate", icon: Users, shortcut: "go-people", keywords: "contacts crm clients", run: () => navigate({ kind: "people" }) },
    { id: "follow-ups", label: "Open follow-ups", group: "Navigate", icon: Users, keywords: "contacts reminders crm", run: () => navigate({ kind: "people", view: "followups" }) },
    { id: "pipeline", label: "Open pipeline", group: "Navigate", icon: Users, keywords: "crm deals opportunities leads sales", run: () => navigate({ kind: "people", view: "pipeline" }) },
    { id: "new-person", label: "New person", group: "Create", icon: Users, keywords: "contact add crm", run: () => newIn({ kind: "people" }) },
    { id: "learning", label: "Open learning", group: "Navigate", icon: GraduationCap, shortcut: "go-learning", keywords: "skills study courses books", run: () => navigate({ kind: "learning" }) },
    { id: "library", label: "Open reading list", group: "Navigate", icon: GraduationCap, keywords: "library books courses learning", run: () => navigate({ kind: "learning", view: "library" }) },
    { id: "new-skill", label: "New skill or interest", group: "Create", icon: GraduationCap, keywords: "learning study topic", run: () => newIn({ kind: "learning", view: "skills" }) },
    { id: "finance", label: "Open finance", group: "Navigate", icon: Wallet, shortcut: "go-finance", keywords: "money budget spending net worth", run: () => navigate({ kind: "finance" }) },
    { id: "transactions", label: "Open transactions", group: "Navigate", icon: Receipt, keywords: "money expenses income", run: () => navigate({ kind: "finance", view: "transactions" }) },
    { id: "new-transaction", label: "New transaction", group: "Create", icon: Receipt, keywords: "expense income money add", run: () => newIn({ kind: "finance", view: "transactions" }) },
    { id: "budgets", label: "Open budgets", group: "Navigate", icon: Wallet, keywords: "money spending limits", run: () => navigate({ kind: "finance", view: "budgets" }) },
    { id: "subscriptions", label: "Open subscriptions and recurring", group: "Navigate", icon: Wallet, keywords: "bills recurring money", run: () => navigate({ kind: "finance", view: "recurring" }) },
    { id: "resources", label: "Open resources", group: "Navigate", icon: Library, shortcut: "go-resources", keywords: "files bookmarks pdf links library", run: () => navigate({ kind: "resources" }) },
    { id: "new-link", label: "Save a link", group: "Create", icon: Upload, keywords: "bookmark url resource", run: () => newIn({ kind: "resources" }) },
    { id: "insights", label: "Open insights", group: "Navigate", icon: BarChart3, shortcut: "go-insights", keywords: "analytics reports stats time allocation", run: () => navigate({ kind: "insights" }) },
    { id: "agents", label: "Open agent board", group: "Navigate", icon: Bot, shortcut: "go-agents", keywords: "ai coding t3 claude codex questions threads", run: () => navigate({ kind: "agents" }) },
    { id: "agents-settings", label: "Agent API settings", group: "General", icon: Bot, keywords: "mcp llms.txt connect token tailscale", run: () => navigate({ kind: "settings", section: "agents" }) },
    { id: "stop-timer", label: "Stop timer", group: "General", icon: Timer, keywords: "time tracking", run: () => stopTimer() },
    { id: "trash", label: "Open trash", group: "Navigate", icon: Trash2, keywords: "deleted restore bin", run: () => navigate({ kind: "trash" }) },
    { id: "backup", label: "Back up now", group: "Data", icon: Archive, keywords: "snapshot save", run: () => void createBackup("manual").then(() => toast({ title: "Backup created", tone: "success" })) },
    { id: "portability", label: "Open import and export", group: "Data", icon: Upload, keywords: "notion obsidian csv markdown migration",
      run: () => navigate({ kind: "settings", section: "portability" }) },
    { id: "integrations", label: "Open integrations", group: "General", icon: Zap, keywords: "calendar caldav google bridge mcp ai",
      run: () => navigate({ kind: "settings", section: "integrations" }) },
    { id: "backups", label: "Manage backups", group: "Data", icon: Archive, keywords: "restore import", run: () => navigate({ kind: "settings", section: "data" }) },
    { id: "export", label: "Export workspace as JSON", group: "Data", icon: Download, keywords: "backup download", run: () => void downloadExport() },
    { id: "shortcuts", label: "Keyboard shortcuts", group: "General", icon: Keyboard, shortcut: "shortcuts", keywords: "help keys", run: openShortcuts },
    { id: "settings", label: "Open settings", group: "General", icon: Settings, shortcut: "settings", keywords: "preferences", run: () => navigate({ kind: "settings" }) },
  ];
}
