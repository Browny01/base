# Roadmap

Each milestone follows: acceptance criteria → smallest complete solution → tests → inspect rendered UI (light + dark) → measure → fix → document → commit.

## Phase 0 — Research and architecture ✓

Assessment of the old codebase, architecture, stack, data model, design system, UI references (from knowledge — see limitation in UI_REFERENCES.md), motion, performance targets, roadmap.

## Phase 1 — Application foundation ✓ (this release)

Shell (sidebar, tabs, split view, inspector, breadcrumbs), design tokens and themes, typography, menus, dialogs, tooltips, toasts, command palette, quick capture, keyboard system, workspace switching, settings, local persistence (IndexedDB + SQLite), undo/redo. Plus minimal working Tasks, Pages and Inbox so the shell is exercised by real data.

## Phase 2 — Documents and knowledge ✓

Done: block editor (TipTap) with headings, lists, checklists, toggles, callouts, quotes, code, tables, images (content-addressed attachments); markdown shortcuts; slash menu; drag-to-move blocks; formatting menu. `[[` / `@` page links, backlinks, unlinked mentions, outline, generic relations table, tags with tag views. Offline full-text search (worker-hosted inverted index). Trash with subtree restore and permanent delete. Daily automatic backups, manual backups, restore/import as new workspaces. Desktop capture via `base --capture` (single-instance) and a registered ⌘⇧Space / Super+Shift+Space shortcut. Activity history in the inspector. Per-view error boundaries.

Moved to Phase 2.5 (knowledge extras): daily notes, page aliases, local and global graph views, orphaned-notes view, synced blocks, columns, maths, document templates, version history, lazy workspace hydration (PERFORMANCE.md §1), a dedicated lightweight capture window.

## Phase 2.5 — Knowledge extras ✓

Daily notes · aliases · global and local graph · orphans view · templates (built-in + your own) · version history · synced blocks · columns · maths (KaTeX) · YouTube embeds (click-to-load) · bookmarks with fetched title/description/thumbnail (editable) · paste-a-URL to embed · fast startup from a workspace snapshot · desktop capture window.

## Phase 3 — Productivity ✓

Projects (status, priority, dates, brief, milestones, progress roll-up, tasks by milestone, documents, timeline) · subtasks · recurring tasks · reminders · calendar (day/week/month, drag to create/move/resize, recurring events, all-day) · time blocking by dragging tasks onto the calendar · time tracking (timer, totals per task/project) · customisable Home (10 widgets, 4 presets, per-workspace layout).

Deferred from Phase 3: areas (Account → Workspace → Area hierarchy), editing a single occurrence of a recurring event, external calendars (Google/ICS/CalDAV → Phase 7), reminders while Base is closed, drag-to-reorder widgets (move up/down for now).

## Phase 4 — Personal OS

Goals hierarchy, habits and routines, journal and reviews (auto-surfaced activity), life roadmap.

## Phase 5 — Custom databases

Collections with typed properties, relations, rollups, formulas (restricted expression engine), table/board/list/gallery/calendar/timeline/chart/tree views, saved views, CSV import/export.

## Phase 6 — Additional modules

Learning, skills, interests, finance (minor-unit integer money), people/CRM, resources/files, insights.

## Phase 7 — Connectivity

Import (Notion, Obsidian, Markdown, CSV, ICS, legacy Base), export, external calendars, optional cloud sync (needs approval for any paid infra), MCP server + scoped tokens for Bridge, optional BYO-key AI.

## Phase 8 — Refinement · Phase 9 — Future

Profiling, accessibility audit, security review, packaging/signing/distribution · mobile, collaboration, public API, plugins.

## Acceptance criteria — first functional release (end of Phase 2)

1. Fresh install opens to a usable Home in < 2 s cold, with no network access.
2. Create, edit, nest, pin, delete and restore pages with the block editor; content survives restart and crash (killed process loses ≤ 1 s of typing).
3. Tasks: create, complete, schedule, prioritise, delete/undo — by keyboard only.
4. Quick capture from anywhere in the app **and** via a global OS shortcut; inbox processing into tasks/pages.
5. `[[links]]` create backlinks visible in the inspector; full-text search finds page content offline in < 150 ms on a 10k-page workspace.
6. Multiple workspaces with strict isolation.
7. Export a workspace and restore it into a clean install with no data loss (automated test).
8. Automatic local backups with a working restore.
9. Light and dark themes, density, text size and reduced motion all applied everywhere.
10. All flows above covered by Playwright; unit tests for store, adapters, migrations; WCAG AA contrast on primary text.
