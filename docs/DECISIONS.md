# Decisions

Short ADRs. Newest last. Change a decision by adding a new entry that supersedes it.

**D-001 · Rebuild in a new repository; keep the old one intact (2026-11-26).** The old `~/base` (Next.js + separate Vite/Tauri apps + Cloudflare + SwiftUI) stays untouched, with branch `backup/pre-rebuild-2026-11-26`. Reused: icon assets only. Desktop identifier changed to `app.base.os` so the new app can never touch the old app's data directory.

**D-002 · One Vite/React codebase for web and desktop.** Platform specifics behind `StorageAdapter` and (later) native-service adapters. No Next.js: there is no server and SSR adds nothing for a local-first app.

**D-003 · Tab + pane navigation instead of a URL router.** Typed routes per tab with their own history. Faster, desktop-like, supports split view. URLs can be layered on later for web sharing.

**D-004 · Plain CSS with design tokens, not Tailwind.** Tokens in CSS variables are the single source of truth; component CSS reads like the spec and can't drift into ad-hoc values. Revisit if it slows development.

**D-005 · In-memory Maps + version counters for workspace data.** Mutate-in-place Maps keep commits O(1); version numbers drive list derivation; rows subscribe to their own record. Avoids copying 50k-entry objects per edit.

**D-006 · Every write goes through `commit()` with undo batches.** One code path for optimistic update, undo/redo and ordered persistence. Typing in documents is excluded from the app undo stack (native textarea undo covers it) to avoid per-keystroke entries.

**D-007 · Soft delete by default.** `deletedAt` on every entity; UI deletes are undoable; permanent deletion will be explicit (Trash, Phase 2).

**D-008 · IndexedDB for web in Phase 1; SQLite WASM/OPFS re-evaluated in Phase 2.** See ARCHITECTURE.md evaluation.

**D-009 · Local dates as `YYYY-MM-DD` strings.** Due/start dates are calendar concepts; storing them as instants causes off-by-one errors across zones/DST.

**D-010 · TanStack Query and Motion not adopted yet.** No remote data; CSS handles Phase 1 motion. Add Motion when drag/layout animation needs it.

**D-011 · Honest placeholders for unbuilt modules.** Modules appear in the sidebar (hideable) and open an empty state stating the phase. Nothing pretends to work.

**D-012 · Shortcuts that conflict with browsers.** ⌘T/⌘W can't be intercepted on the web, so tabs use ⌘⌥T / ⌘⌥W. ⌘N is intercepted where the browser allows; `C` is the reliable alternative.

**D-014 · TipTap 3 for the block editor; own drag handle.** TipTap's official drag handle pulls in Yjs as a peer dependency; a ~120-line handle using ProseMirror's native drag (`view.dragging`) avoids that until collaboration needs Yjs anyway.

**D-015 · Full-text search in a Web Worker on both platforms (not FTS5 yet).** One implementation, unit-testable, keeps typing smooth, and meets the target (10k pages searched in well under 150 ms). SQLite FTS5 stays the plan when the desktop stops loading whole workspaces into memory.

**D-016 · Links are relations derived from the document.** Saving a page diffs its `wikiLink` nodes against `relations(kind=link)` in the same commit. Backlinks never drift from content and need no separate sync logic.

**D-017 · Restores and imports create new workspaces.** Every id is remapped on import, so restoring can't overwrite or collide with live data. The user deletes what they don't need.

**D-018 · Backups are JSON snapshots stored beside, not inside, the live data.** Desktop writes files to `<app data>/backups/` (atomic rename); web stores them in a separate IndexedDB store. Daily automatic, keep 10.

**D-019 · Attachments are content-addressed (SHA-256) blobs in local storage.** Dedup for free; documents reference `attachment:<hash>`, never data URLs.

**D-020 · Desktop capture = single-instance `base --capture` + best-effort global shortcut.** Wayland doesn't let apps grab global keys, so the reliable path is a window-manager binding that runs the CLI.

**D-013 · Example workspaces are not seeded.** First run creates one "Personal" workspace with a welcome page and three starter tasks. Business workspaces (Systemly, Bridge, …) are created by the user.
