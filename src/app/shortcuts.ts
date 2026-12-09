/**
 * Keyboard shortcut registry. The same definitions drive the global handler,
 * the shortcut reference dialog (?) and the hints in menus and the palette.
 *
 * Key syntax: "mod+k" (⌘ on macOS, Ctrl elsewhere), "mod+shift+z", "alt+arrowleft",
 * single keys like "q" or "?", and two-key sequences like "g h".
 */
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export interface ShortcutDef {
  id: string;
  keys: string[];
  label: string;
  group: "General" | "Navigation" | "Layout" | "Create" | "Lists" | "Agents";
  /** When true the shortcut also fires while typing in a field. */
  global?: boolean;
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: "palette", keys: ["mod+k"], label: "Command palette", group: "General", global: true },
  { id: "goto", keys: ["mod+p"], label: "Go to page or view", group: "General", global: true },
  { id: "capture", keys: ["q"], label: "Quick capture to Inbox", group: "Create" },
  { id: "new", keys: ["mod+n", "c"], label: "New item in current view", group: "Create" },
  { id: "new-page", keys: ["mod+alt+n"], label: "New page", group: "Create", global: true },
  { id: "undo", keys: ["mod+z"], label: "Undo", group: "General" },
  { id: "redo", keys: ["mod+shift+z"], label: "Redo", group: "General" },
  { id: "shortcuts", keys: ["?"], label: "Keyboard shortcuts", group: "General" },
  { id: "settings", keys: ["mod+,"], label: "Settings", group: "General", global: true },
  { id: "go-home", keys: ["g h"], label: "Go to Home", group: "Navigation" },
  { id: "go-inbox", keys: ["g i"], label: "Go to Inbox", group: "Navigation" },
  { id: "go-today", keys: ["g t"], label: "Go to Today", group: "Navigation" },
  { id: "go-upcoming", keys: ["g u"], label: "Go to Upcoming", group: "Navigation" },
  { id: "go-pages", keys: ["g p"], label: "Go to Pages", group: "Navigation" },
  { id: "go-daily", keys: ["g d"], label: "Go to today's note", group: "Navigation" },
  { id: "go-calendar", keys: ["g c"], label: "Go to Calendar", group: "Navigation" },
  { id: "go-projects", keys: ["g o"], label: "Go to Projects", group: "Navigation" },
  { id: "go-graph", keys: ["g g"], label: "Go to Graph", group: "Navigation" },
  { id: "go-planner", keys: ["g w"], label: "Go to Planner", group: "Navigation" },
  { id: "go-goals", keys: ["g l"], label: "Go to Goals", group: "Navigation" },
  { id: "go-habits", keys: ["g b"], label: "Go to Habits", group: "Navigation" },
  { id: "go-journal", keys: ["g j"], label: "Go to Journal", group: "Navigation" },
  { id: "go-databases", keys: ["g a"], label: "Go to Databases", group: "Navigation" },
  { id: "go-people", keys: ["g e"], label: "Go to People", group: "Navigation" },
  { id: "go-learning", keys: ["g s"], label: "Go to Learning", group: "Navigation" },
  { id: "go-finance", keys: ["g f"], label: "Go to Finance", group: "Navigation" },
  { id: "go-resources", keys: ["g r"], label: "Go to Resources", group: "Navigation" },
  { id: "go-insights", keys: ["g n"], label: "Go to Insights", group: "Navigation" },
  { id: "go-agents", keys: ["g m"], label: "Go to Agents", group: "Navigation" },
  { id: "back", keys: ["mod+[", "alt+arrowleft"], label: "Back", group: "Navigation", global: true },
  { id: "forward", keys: ["mod+]", "alt+arrowright"], label: "Forward", group: "Navigation", global: true },
  { id: "sidebar", keys: ["mod+\\"], label: "Toggle sidebar", group: "Layout", global: true },
  { id: "inspector", keys: ["mod+."], label: "Toggle inspector", group: "Layout", global: true },
  { id: "split", keys: ["mod+shift+\\"], label: "Toggle split view", group: "Layout", global: true },
  { id: "find-page", keys: ["mod+f"], label: "Find in page", group: "Navigation" },
  { id: "focus-mode", keys: ["mod+shift+f"], label: "Focus mode", group: "Layout", global: true },
  { id: "new-tab", keys: ["mod+alt+t"], label: "New tab", group: "Layout", global: true },
  { id: "close-tab", keys: ["mod+alt+w"], label: "Close tab", group: "Layout", global: true },
  { id: "list-down", keys: ["j", "arrowdown"], label: "Next item", group: "Lists" },
  { id: "list-up", keys: ["k", "arrowup"], label: "Previous item", group: "Lists" },
  { id: "list-toggle", keys: ["x"], label: "Complete / reopen task", group: "Lists" },
  { id: "list-edit", keys: ["enter"], label: "Edit / open item", group: "Lists" },
  { id: "list-priority", keys: ["1", "2", "3", "4", "0"], label: "Set priority", group: "Lists" },
  { id: "list-today", keys: ["t"], label: "Schedule for today", group: "Lists" },
  { id: "list-delete", keys: ["backspace"], label: "Delete (undoable)", group: "Lists" },
  { id: "escape", keys: ["escape"], label: "Close overlay / deselect", group: "General" },
  // Agent board (handled by the board view; j/k move between items as in lists).
  { id: "agents-answer", keys: ["1", "2", "3", "4", "5", "6", "7", "8", "9"], label: "Pick that answer (waits 6 s, undoable)", group: "Agents" },
  { id: "agents-reply", keys: ["r"], label: "Reply to the selected item", group: "Agents" },
  { id: "agents-done", keys: ["e"], label: "Mark done / dismiss", group: "Agents" },
  { id: "agents-open", keys: ["o"], label: "Open thread or details", group: "Agents" },
  { id: "agents-undo", keys: ["z"], label: "Undo the last answer", group: "Agents" },
  { id: "agents-note", keys: ["c"], label: "Leave a note for your agents", group: "Agents" },
  { id: "agents-task", keys: ["t"], label: "Add a task", group: "Agents" },
];

export const shortcutById = (id: string) => SHORTCUTS.find((s) => s.id === id);

const KEY_LABEL: Record<string, string> = {
  mod: isMac ? "⌘" : "Ctrl",
  shift: isMac ? "⇧" : "Shift",
  alt: isMac ? "⌥" : "Alt",
  arrowleft: "←",
  arrowright: "→",
  arrowup: "↑",
  arrowdown: "↓",
  enter: "↵",
  escape: "Esc",
  backspace: "⌫",
};

/** "mod+shift+z" → ["⌘","⇧","Z"]; "g h" → ["G","then","H"]. */
export function formatKeys(keys: string): string[] {
  if (keys.includes(" ")) {
    const [a, b] = keys.split(" ");
    return [...formatKeys(a!), "then", ...formatKeys(b!)];
  }
  return keys.split("+").map((k) => KEY_LABEL[k] ?? (k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1)));
}

/** Normalises a keyboard event to the registry syntax. */
export function eventToCombo(e: KeyboardEvent): string {
  const key = e.key.toLowerCase();
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push("mod");
  if (e.altKey) parts.push("alt");
  // Shift is implicit for symbols such as "?"; only record it for modified/named keys.
  if (e.shiftKey && (mod || e.altKey || key.length > 1)) parts.push("shift");
  // With Alt held, macOS reports composed characters; fall back to the physical key.
  let k = key;
  if (e.altKey && e.code.startsWith("Key")) k = e.code.slice(3).toLowerCase();
  if (e.code === "Backslash") k = "\\";
  parts.push(k);
  return parts.join("+");
}

export function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (t as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "range", "color"].includes(type);
  }
  return false;
}

/** True while a dialog or menu is open. Ignores ones animating closed. */
export function isOverlayOpen(): boolean {
  return !!document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]');
}
