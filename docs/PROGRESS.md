# Progress

## 2026-11-26 — Phase 2: documents and knowledge

**Works now:**

- **Block editor** (TipTap 3): headings, bulleted/numbered lists, checklists, toggles, callouts, quotes, code blocks, tables, dividers, images. Markdown shortcuts (`#`, `-`, `1.`, `[]`, `>`, ```` ``` ````, `---`). `/` menu with fuzzy filtering. Bubble menu for bold/italic/strike/code/link. Hover gutter: `+` adds a block, grip drags it. Autosave 400 ms + flush on blur/hide/unload/unmount. Phase 1 plain-text pages convert on open.
- **Links:** `[[` or `@` opens a page picker (or creates the page). Links show the target's live title, open on click (⌘/Ctrl-click → new tab), and show as struck-through if the target is deleted.
- **Inspector for pages:** outline (click to scroll), backlinks, unlinked mentions, history.
- **Tags:** add under the page title, sidebar Tags section, tag view, palette search for tags.
- **Search:** palette searches page *content* offline via a Web Worker index, with snippets.
- **Trash:** delete moves a page and its subpages to Trash; restore brings the subtree back (lifting to top level if the parent is still deleted); permanent delete with confirmation; Empty trash.
- **Backups:** automatic daily snapshot of all workspaces (last 10 kept), Back up now, restore or import a file as *new* workspaces with remapped ids (never overwrites). Desktop stores backup files in `<app data>/backups/`.
- **History:** creation and edits logged per task/page (typing coalesced to one entry per 10 min).
- **Desktop:** SQLite schema v2 (relations, tags, attachments, activity, backup index); `base --capture` opens capture in the running app; global shortcut registered where the OS allows.
- **Resilience:** a crashing view shows an inline error with "Try again" instead of blanking the app.

**Verified:** typecheck clean; 42 unit tests; 15 Playwright e2e tests (blocks persist across reload, backlinks, trash restore/purge, full-text search, tags, backup→restore); 4 Rust tests; desktop launched against the Phase 1 database and migrated v1→v2, wrote its first automatic backup, and a second `base --capture` handed off and exited in 144 ms. Editor screenshots inspected in light and dark.

**Not verified / limitations:**

- The capture dialog opening from `base --capture` on desktop was not visually confirmed (no screen access); the event path is the same one the web build uses.
- The global shortcut registers without error on Linux, but Wayland compositors generally don't deliver app-registered global keys. On Hyprland bind it yourself: `bind = SUPER SHIFT, SPACE, exec, base --capture`.
- Export/backup JSON excludes image bytes (attachments are content-addressed in local storage). Restores on the same device keep images; moving to another device loses them until attachment export lands.
- No table row/column controls beyond keyboard (Tab adds a row at the end).
- Page typing isn't in the app-level undo stack (editor-native undo handles it).
- Editor chunk is 168 KB gzip, loaded on first page open.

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
