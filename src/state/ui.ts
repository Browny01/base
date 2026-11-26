import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Route } from "@/app/routes";
import { sameRoute, routeKey } from "@/app/routes";
import type { Id } from "@/domain/types";

/**
 * Per-device UI state (layout, tabs, appearance). Persisted to localStorage
 * because it is a viewer convenience, not user data. Losing it is harmless.
 */

export type ThemePref = "system" | "light" | "dark";
export type Density = "compact" | "default" | "comfortable";
export type TextSize = "small" | "default" | "large" | "xlarge";
export type MotionPref = "system" | "reduced" | "full";

export interface Appearance {
  theme: ThemePref;
  accent: string;
  density: Density;
  textSize: TextSize;
  motion: MotionPref;
}

export interface Tab {
  id: string;
  history: Route[];
  index: number;
}

export type Pane = "primary" | "secondary";

export interface Selection {
  kind: "task" | "page" | "capture";
  id: Id;
}

interface UiState {
  appearance: Appearance;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  inspectorOpen: boolean;
  inspectorWidth: number;
  hiddenModules: string[];
  collapsedSections: string[];
  sectionOrder: string[];
  expandedPages: string[];
  tabs: Tab[];
  /** Tab shown in each pane. Secondary is null when not split. */
  panes: { primary: string; secondary: string | null };
  focusedPane: Pane;
  recent: Route[];
  focusMode: boolean;
  /** Planning: working hours (minutes from midnight) and working weekdays (0 = Sunday). */
  workHours: { start: number; end: number; days: number[] };
  /** Desktop: closing the window hides Base to the tray so reminders keep firing. */
  runInBackground: boolean;
  /** Journal: custom daily prompts (empty = built-in prompts) and privacy. */
  journalPrompts: string[];
  /** Blur previews of private entries until hovered or opened. */
  blurPrivate: boolean;
  /** New journal entries start private. */
  privateByDefault: boolean;
  /** Transient (not persisted) */
  selection: Selection | null;
  paletteOpen: false | "all" | "goto";
  captureOpen: boolean;
  shortcutsOpen: boolean;
}

export const DEFAULT_SECTIONS = ["pinned", "projects", "pages", "tags", "modules", "recent"];

const newTabId = () => Math.random().toString(36).slice(2, 10);
const firstTab: Tab = { id: "t-home", history: [{ kind: "home" }], index: 0 };

export const useUi = create<UiState>()(
  persist(
    (): UiState => ({
      appearance: { theme: "system", accent: "#5e7cf0", density: "default", textSize: "default", motion: "system" } as Appearance,
      sidebarWidth: 244,
      sidebarCollapsed: false,
      inspectorOpen: false,
      inspectorWidth: 320,
      hiddenModules: [] as string[],
      collapsedSections: [] as string[],
      sectionOrder: DEFAULT_SECTIONS,
      expandedPages: [] as string[],
      tabs: [firstTab],
      panes: { primary: firstTab.id, secondary: null as string | null },
      focusedPane: "primary" as Pane,
      recent: [] as Route[],
      focusMode: false,
      workHours: { start: 9 * 60, end: 17 * 60, days: [1, 2, 3, 4, 5] },
      runInBackground: true,
      journalPrompts: [] as string[],
      blurPrivate: true,
      privateByDefault: false,
      selection: null as Selection | null,
      paletteOpen: false as UiState["paletteOpen"],
      captureOpen: false,
      shortcutsOpen: false,
    }),
    {
      name: "base.ui",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => {
        const { selection: _s, paletteOpen: _p, captureOpen: _c, shortcutsOpen: _k, ...rest } = s;
        return rest;
      },
    },
  ),
);

const set = useUi.setState;
const get = useUi.getState;

// ---------------------------------------------------------------------------
// Tabs and navigation

export const currentRoute = (tab: Tab): Route => tab.history[tab.index] ?? { kind: "home" };

export function focusedTab(): Tab {
  const s = get();
  const id = s.focusedPane === "secondary" && s.panes.secondary ? s.panes.secondary : s.panes.primary;
  return s.tabs.find((t) => t.id === id) ?? s.tabs[0]!;
}

function updateTab(id: string, fn: (t: Tab) => Tab) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? fn(t) : t)) }));
}

let recentFilter: (r: Route) => boolean = () => true;

/** Drops a route from recents (e.g. a page that just became private). */
export function forgetRecent(route: Route) {
  set((s) => ({ recent: s.recent.filter((r) => !sameRoute(r, route)) }));
}
/** Lets the data layer keep some routes (private journal pages) out of recents. */
export function setRecentFilter(fn: (r: Route) => boolean) {
  recentFilter = fn;
}

function pushRecent(input: Route) {
  if (input.kind === "settings" || !recentFilter(input)) return;
  // Sub-views (project tabs, calendar dates) collapse into one recent entry.
  const route: Route =
    input.kind === "project" ? { kind: "project", id: input.id }
    : input.kind === "calendar" ? { kind: "calendar" }
    : input.kind === "planner" ? { kind: "planner" }
    : input.kind === "goals" ? { kind: "goals" }
    : input.kind === "habits" ? { kind: "habits" }
    : input.kind === "journal" ? { kind: "journal" }
    : input.kind === "habit" || input.kind === "goal" ? input
    : input.kind === "daily" ? { kind: "daily" }
    : input;
  set((s) => ({ recent: [route, ...s.recent.filter((r) => !sameRoute(r, route))].slice(0, 12) }));
}

/** Navigate the focused pane's tab. */
export function navigate(route: Route, opts: { newTab?: boolean; pane?: Pane } = {}) {
  if (opts.newTab) return openTab(route);
  const pane = opts.pane ?? get().focusedPane;
  const s = get();
  const tabId = pane === "secondary" && s.panes.secondary ? s.panes.secondary : s.panes.primary;
  updateTab(tabId, (t) => {
    if (sameRoute(currentRoute(t), route)) return t;
    const history = [...t.history.slice(0, t.index + 1), route].slice(-50);
    return { ...t, history, index: history.length - 1 };
  });
  set({ selection: null });
  pushRecent(route);
}

export function openTab(route: Route) {
  const tab: Tab = { id: newTabId(), history: [route], index: 0 };
  set((s) => {
    const tabs = [...s.tabs, tab];
    const panes = s.focusedPane === "secondary" && s.panes.secondary
      ? { ...s.panes, secondary: tab.id }
      : { ...s.panes, primary: tab.id };
    return { tabs, panes, selection: null };
  });
  pushRecent(route);
}

export function activateTab(id: string) {
  set((s) => {
    if (s.panes.primary === id) return { focusedPane: "primary" };
    if (s.panes.secondary === id) return { focusedPane: "secondary" };
    return s.focusedPane === "secondary" && s.panes.secondary
      ? { panes: { ...s.panes, secondary: id } }
      : { panes: { ...s.panes, primary: id } };
  });
}

export function closeTab(id: string) {
  const s = get();
  if (s.tabs.length === 1) {
    // Closing the last tab resets it to Home rather than leaving an empty window.
    set({ tabs: [{ ...firstTab, id: newTabId() }] });
    set((x) => ({ panes: { primary: x.tabs[0]!.id, secondary: null }, focusedPane: "primary" }));
    return;
  }
  const idx = s.tabs.findIndex((t) => t.id === id);
  const tabs = s.tabs.filter((t) => t.id !== id);
  const visible = new Set([s.panes.primary, s.panes.secondary]);
  const fallback = tabs.find((t) => !visible.has(t.id)) ?? tabs[Math.max(0, idx - 1)]!;
  let { primary, secondary } = s.panes;
  let focusedPane = s.focusedPane;
  if (primary === id) {
    if (secondary) {
      primary = secondary;
      secondary = null;
      focusedPane = "primary";
    } else primary = fallback.id;
  } else if (secondary === id) {
    secondary = null;
    focusedPane = "primary";
  }
  set({ tabs, panes: { primary, secondary }, focusedPane });
}

export function goBack() {
  const t = focusedTab();
  if (t.index > 0) updateTab(t.id, (x) => ({ ...x, index: x.index - 1 }));
}
export function goForward() {
  const t = focusedTab();
  if (t.index < t.history.length - 1) updateTab(t.id, (x) => ({ ...x, index: x.index + 1 }));
}

export function toggleSplit() {
  const s = get();
  if (s.panes.secondary) {
    set({ panes: { ...s.panes, secondary: null }, focusedPane: "primary" });
    return;
  }
  const route = currentRoute(focusedTab());
  const tab: Tab = { id: newTabId(), history: [route], index: 0 };
  set({ tabs: [...s.tabs, tab], panes: { ...s.panes, secondary: tab.id }, focusedPane: "secondary" });
}

export function focusPane(p: Pane) {
  if (get().focusedPane !== p) set({ focusedPane: p });
}

/** Removes history entries pointing at a page that no longer exists. */
export function forgetRoute(route: Route) {
  const key = routeKey(route);
  set((s) => ({ recent: s.recent.filter((r) => routeKey(r) !== key) }));
}

// ---------------------------------------------------------------------------
// Layout

export const toggleSidebar = () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
export const toggleInspector = () => set((s) => ({ inspectorOpen: !s.inspectorOpen }));
export const toggleFocusMode = () => set((s) => ({ focusMode: !s.focusMode }));
export const setSelection = (selection: Selection | null) => set({ selection });

export function toggleSection(id: string) {
  set((s) => ({
    collapsedSections: s.collapsedSections.includes(id)
      ? s.collapsedSections.filter((x) => x !== id)
      : [...s.collapsedSections, id],
  }));
}

export function moveSection(id: string, delta: -1 | 1) {
  set((s) => {
    const order = [...s.sectionOrder];
    const i = order.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return s;
    [order[i], order[j]] = [order[j]!, order[i]!];
    return { sectionOrder: order };
  });
}

export function toggleModuleHidden(id: string) {
  set((s) => ({
    hiddenModules: s.hiddenModules.includes(id) ? s.hiddenModules.filter((x) => x !== id) : [...s.hiddenModules, id],
  }));
}

export function togglePageExpanded(id: string, open?: boolean) {
  set((s) => {
    const has = s.expandedPages.includes(id);
    const want = open ?? !has;
    if (want === has) return s;
    return { expandedPages: want ? [...s.expandedPages, id] : s.expandedPages.filter((x) => x !== id) };
  });
}

// ---------------------------------------------------------------------------
// Appearance

export function setAppearance(patch: Partial<Appearance>) {
  set((s) => ({ appearance: { ...s.appearance, ...patch } }));
}

const darkQuery = typeof matchMedia !== "undefined" ? matchMedia("(prefers-color-scheme: dark)") : null;

export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  const theme = a.theme === "system" ? (darkQuery?.matches ? "dark" : "light") : a.theme;
  root.dataset.theme = theme;
  root.dataset.density = a.density;
  root.dataset.textSize = a.textSize;
  if (a.motion === "system") delete root.dataset.motion;
  else root.dataset.motion = a.motion;
  root.style.setProperty("--accent", a.accent);
  try {
    // Mirrored for the pre-paint script in index.html.
    localStorage.setItem("base.appearance", JSON.stringify(a));
  } catch {
    /* ignore */
  }
}

export function watchAppearance() {
  applyAppearance(get().appearance);
  let prev = get().appearance;
  const unsub = useUi.subscribe((s) => {
    if (s.appearance !== prev) {
      prev = s.appearance;
      applyAppearance(prev);
    }
  });
  const onSystem = () => get().appearance.theme === "system" && applyAppearance(get().appearance);
  darkQuery?.addEventListener("change", onSystem);
  return () => {
    unsub();
    darkQuery?.removeEventListener("change", onSystem);
  };
}
