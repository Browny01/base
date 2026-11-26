# Progress

## 2026-11-26 — Phase 0 + Phase 1 foundation

**Works now (web and desktop builds):**

- Shell: resizable/collapsible sidebar with hover-peek, workspace switcher, nested page tree, pinned, modules (hideable), recent, reorderable sections; tab strip with per-tab history, middle-click close, context menu; split view (two panes, focus indicator); resizable inspector; breadcrumbs; focus mode.
- Command palette (⌘K) and Go-to (⌘P): fuzzy search across navigation, commands, pages and open tasks; grouped; highlighted matches; ⌘↵ opens in a new tab.
- Quick capture (Q) into the Inbox; inbox processing into task/page/archive by key or button.
- Tasks: Today / Upcoming / Anytime / Someday / Logbook; inline composer; virtualised list; j/k, x, 1–4/0, t, s, Enter (rename), ⌫ (delete with undo); context menu; inspector details (status, priority, due, someday, notes).
- Pages: create, nest, pin, rename, write (plain text, autosave 350 ms + flush on blur/hide/unload), delete with undo/restore; all-pages list.
- Settings: theme (system/light/dark), accent presets + custom, density, text size, motion; workspaces; sidebar modules; shortcut list; data (engine, counts, JSON export, large-workspace generator).
- Undo/redo (⌘Z / ⌘⇧Z) for all structured edits, with toasts.
- Storage: IndexedDB (web), SQLite via Tauri commands (desktop).

**Verified:** typecheck clean; 23 unit tests; 9 Playwright e2e tests (incl. 50k-task perf run); 3 Rust tests; screenshots of key screens in light and dark inspected.

**Not done / limitations:**

- Page body is plain text — the block editor is Phase 2.
- Home widgets are fixed (Today, Inbox, Pinned, Recent); customisation is Phase 3.
- No global OS capture shortcut yet; no automatic backups yet (JSON export only).
- Large-workspace cold load (60k records) is 2.4 s on web — over target; plan in PERFORMANCE.md.
- Reference apps were not inspected live (UI_REFERENCES.md).
- Modules other than Home/Inbox/Tasks/Pages/Settings are placeholders.
- Tauri desktop not yet tested on macOS.
