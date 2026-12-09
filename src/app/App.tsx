import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useUi, toggleSidebar, toggleInspector, toggleSplit, toggleFocusMode, goBack, goForward, navigate, openTab, closeTab, focusedTab } from "@/state/ui";
import { useData } from "@/data/store";
import { TooltipProvider, Toaster } from "@/design/ui";
import { Sidebar } from "./shell/Sidebar";
import { TabBar } from "./shell/TabBar";
import { Pane } from "./shell/Pane";
import { Inspector } from "./shell/Inspector";
import { CommandPalette } from "./shell/CommandPalette";
import { QuickCapture } from "./shell/QuickCapture";
import { ShortcutsDialog } from "./shell/ShortcutsDialog";
import { SHORTCUTS, eventToCombo, isEditableTarget, isOverlayOpen } from "./shortcuts";
import { newInContext, newPage, openCapture, openPalette, openShortcuts, runRedo, runUndo } from "./actions";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const HANDLERS: Record<string, () => void> = {
  palette: () => {
    const open = useUi.getState().paletteOpen;
    useUi.setState({ paletteOpen: open ? false : "all" });
  },
  goto: () => openPalette("goto"),
  capture: openCapture,
  new: newInContext,
  "new-page": () => newPage(),
  undo: runUndo,
  redo: runRedo,
  shortcuts: openShortcuts,
  settings: () => navigate({ kind: "settings" }),
  "go-home": () => navigate({ kind: "home" }),
  "go-inbox": () => navigate({ kind: "inbox" }),
  "go-today": () => navigate({ kind: "tasks", view: "today" }),
  "go-upcoming": () => navigate({ kind: "tasks", view: "upcoming" }),
  "go-pages": () => navigate({ kind: "pages" }),
  "go-daily": () => navigate({ kind: "daily" }),
  "go-calendar": () => navigate({ kind: "calendar" }),
  "go-projects": () => navigate({ kind: "projects" }),
  "go-graph": () => navigate({ kind: "graph" }),
  "go-planner": () => navigate({ kind: "planner" }),
  "go-goals": () => navigate({ kind: "goals" }),
  "go-habits": () => navigate({ kind: "habits" }),
  "go-journal": () => navigate({ kind: "journal" }),
  "go-databases": () => navigate({ kind: "databases" }),
  "go-people": () => navigate({ kind: "people" }),
  "go-learning": () => navigate({ kind: "learning" }),
  "go-finance": () => navigate({ kind: "finance" }),
  "go-resources": () => navigate({ kind: "resources" }),
  "go-insights": () => navigate({ kind: "insights" }),
  "go-agents": () => navigate({ kind: "agents" }),
  back: goBack,
  forward: goForward,
  sidebar: toggleSidebar,
  inspector: toggleInspector,
  split: toggleSplit,
  "focus-mode": toggleFocusMode,
  "new-tab": () => openTab({ kind: "home" }),
  "close-tab": () => closeTab(focusedTab().id),
};

/** combo → shortcut id, built once. List shortcuts are handled by the list views. */
const COMBOS = new Map<string, { id: string; global: boolean }>();
for (const s of SHORTCUTS) {
  if (!HANDLERS[s.id]) continue;
  for (const k of s.keys) COMBOS.set(k, { id: s.id, global: !!s.global });
}

function useGlobalShortcuts() {
  useEffect(() => {
    let pending: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const combo = eventToCombo(e);
      const overlayOpen = isOverlayOpen();
      const editing = isEditableTarget(e.target);

      if (pending) {
        const seq = COMBOS.get(`${pending} ${combo}`);
        pending = null;
        clearTimeout(timer);
        if (seq && !editing && !overlayOpen) {
          e.preventDefault();
          HANDLERS[seq.id]!();
          return;
        }
      }
      const hit = COMBOS.get(combo);
      if (hit) {
        if ((editing || overlayOpen) && !hit.global) return;
        if (overlayOpen && hit.id !== "palette") return;
        e.preventDefault();
        HANDLERS[hit.id]!();
        return;
      }
      if (!editing && !overlayOpen && combo === "g") {
        pending = "g";
        timer = setTimeout(() => (pending = null), 900);
      }
      if (combo === "escape" && !overlayOpen && !editing) {
        if (useUi.getState().focusMode) toggleFocusMode();
        else useUi.setState({ selection: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Pointer-driven resize that writes a CSS variable during drag and commits once. */
function useResize(
  appRef: React.RefObject<HTMLDivElement | null>,
  cssVar: string,
  min: number,
  max: number,
  direction: 1 | -1,
  commit: (w: number) => void,
) {
  return (e: React.PointerEvent) => {
    const app = appRef.current;
    if (!app) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    handle.dataset.active = "";
    app.dataset.resizing = "";
    const startX = e.clientX;
    const start = parseFloat(getComputedStyle(app).getPropertyValue(cssVar)) || min;
    let w = start;
    const move = (ev: PointerEvent) => {
      w = clamp(start + (ev.clientX - startX) * direction, min, max);
      app.style.setProperty(cssVar, `${w}px`);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      delete handle.dataset.active;
      delete app.dataset.resizing;
      commit(Math.round(w));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  };
}

export function App() {
  const status = useData((s) => s.status);
  const error = useData((s) => s.error);
  const sidebarCollapsed = useUi((s) => s.sidebarCollapsed);
  const sidebarWidth = useUi((s) => s.sidebarWidth);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const inspectorWidth = useUi((s) => s.inspectorWidth);
  const panes = useUi((s) => s.panes);
  const focusMode = useUi((s) => s.focusMode);
  const appRef = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState(false);
  useGlobalShortcuts();

  // Start collapsed on narrow windows.
  useEffect(() => {
    if (window.innerWidth < 760 && !useUi.getState().sidebarCollapsed) useUi.setState({ sidebarCollapsed: true });
  }, []);

  const resizeSidebar = useResize(appRef, "--sidebar-w", 200, 360, 1, (w) => useUi.setState({ sidebarWidth: w }));
  const resizeInspector = useResize(appRef, "--inspector-w", 260, 520, -1, (w) => useUi.setState({ inspectorWidth: w }));

  if (status === "loading") return <div className="boot" aria-busy="true" />;
  if (status === "error") {
    return (
      <div className="boot">
        <div className="boot-error">
          <strong>Base couldn't open its local database.</strong>
          <span className="muted">{error}</span>
          <span className="faint">Your data has not been modified. Close other Base tabs and reload.</span>
        </div>
      </div>
    );
  }

  const collapsed = sidebarCollapsed || focusMode;
  const style = { "--sidebar-w": `${sidebarWidth}px`, "--inspector-w": `${inspectorWidth}px` } as CSSProperties;

  return (
    <TooltipProvider>
      <div
        ref={appRef}
        className="app"
        style={style}
        data-sidebar={collapsed ? "collapsed" : "open"}
        data-peek={collapsed && peek && !focusMode ? "" : undefined}
        data-focus-mode={focusMode ? "" : undefined}
      >
        {collapsed && !focusMode && <div className="sidebar-peek-zone" onPointerEnter={() => setPeek(true)} />}
        <div className="sidebar-slot" onPointerLeave={() => setPeek(false)} inert={collapsed && !peek ? true : undefined}>
          <Sidebar />
          {!collapsed && <div className="resize-handle" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onPointerDown={resizeSidebar} onDoubleClick={() => useUi.setState({ sidebarWidth: 244 })} />}
        </div>
        <main className="main">
          {!focusMode && <TabBar />}
          <div className="panel" data-split={panes.secondary ? "" : undefined}>
            <Pane pane="primary" tabId={panes.primary} />
            {panes.secondary && <Pane pane="secondary" tabId={panes.secondary} />}
            {!focusMode && (
              <div className="inspector-slot" data-open={inspectorOpen}>
                {inspectorOpen && <div className="resize-handle" role="separator" aria-orientation="vertical" aria-label="Resize inspector" onPointerDown={resizeInspector} />}
                <Inspector />
              </div>
            )}
          </div>
        </main>
      </div>
      <CommandPalette />
      <QuickCapture />
      <ShortcutsDialog />
      <Toaster />
    </TooltipProvider>
  );
}
