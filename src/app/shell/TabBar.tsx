import { ArrowLeft, ArrowRight, Columns2, PanelLeft, Plus, X } from "lucide-react";
import { IconButton, ContextMenu } from "@/design/ui";
import {
  activateTab, closeTab, currentRoute, goBack, goForward, openTab, toggleSidebar, toggleSplit, useUi, focusedTab,
  type Tab,
} from "@/state/ui";
import { useRouteMeta } from "../routeMeta";
import { TimerBadge } from "./TimerBadge";

function TabItem({ tab, selected, visible }: { tab: Tab; selected: boolean; visible: boolean }) {
  const route = currentRoute(tab);
  const meta = useRouteMeta(route);
  const Icon = meta.icon;
  return (
    <ContextMenu
      items={[
        { label: "Close tab", icon: X, onSelect: () => closeTab(tab.id) },
        { label: "Duplicate tab", icon: Plus, onSelect: () => openTab(route) },
      ]}
    >
      <div
        role="tab"
        tabIndex={0}
        aria-selected={selected}
        data-visible={visible}
        className="tab"
        title={meta.title}
        onMouseDown={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            closeTab(tab.id);
          }
        }}
        onClick={() => activateTab(tab.id)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && activateTab(tab.id)}
      >
        <Icon className="tab-icon" strokeWidth={1.75} />
        <span className="truncate">{meta.title}</span>
        <button
          className="icon-btn icon-btn-sm tab-close"
          aria-label={`Close ${meta.title}`}
          onClick={(e) => {
            e.stopPropagation();
            closeTab(tab.id);
          }}
        >
          <X strokeWidth={2} />
        </button>
      </div>
    </ContextMenu>
  );
}

export function TabBar() {
  const tabs = useUi((s) => s.tabs);
  const panes = useUi((s) => s.panes);
  const focused = useUi((s) => (s.focusedPane === "secondary" && s.panes.secondary ? s.panes.secondary : s.panes.primary));
  const collapsed = useUi((s) => s.sidebarCollapsed);
  // Re-render on history changes so back/forward enablement stays correct.
  const tab = useUi(() => focusedTab());
  return (
    <div className="tabbar" data-tauri-drag-region>
      <div className="tabbar-nav">
        {collapsed && <IconButton icon={PanelLeft} label="Show sidebar" shortcut="sidebar" size="sm" onClick={toggleSidebar} />}
        <IconButton icon={ArrowLeft} label="Back" shortcut="back" size="sm" disabled={tab.index === 0} onClick={goBack} />
        <IconButton icon={ArrowRight} label="Forward" shortcut="forward" size="sm" disabled={tab.index >= tab.history.length - 1} onClick={goForward} />
      </div>
      <div className="tabs" role="tablist" aria-label="Open tabs">
        {tabs.map((t) => (
          <TabItem key={t.id} tab={t} selected={t.id === focused} visible={t.id === panes.primary || t.id === panes.secondary} />
        ))}
        <IconButton icon={Plus} label="New tab" shortcut="new-tab" size="sm" onClick={() => openTab({ kind: "home" })} />
      </div>
      <TimerBadge />
      <IconButton icon={Columns2} label="Split view" shortcut="split" size="sm" aria-pressed={!!panes.secondary} onClick={toggleSplit} />
    </div>
  );
}
