# Roadmap

Each milestone follows: acceptance criteria → smallest complete solution → tests → inspect rendered UI (light + dark) → measure → fix → document → commit.

## Phase 0 — Research and architecture ✓

Assessment of the old codebase, architecture, stack, data model, design system, UI references (from knowledge — see limitation in UI_REFERENCES.md), motion, performance targets, roadmap.

## Phase 1 — Application foundation ✓ (this release)

Shell (sidebar, tabs, split view, inspector, breadcrumbs), design tokens and themes, typography, menus, dialogs, tooltips, toasts, command palette, quick capture, keyboard system, workspace switching, settings, local persistence (IndexedDB + SQLite), undo/redo. Plus minimal working Tasks, Pages and Inbox so the shell is exercised by real data.

## Phase 2 — Documents and knowledge

Block editor (TipTap): headings, lists, checklists, toggles, callouts, quotes, code, tables, images; markdown shortcuts; slash menu; drag blocks. Wiki-links `[[ ]]`, mentions, backlinks, relations table, tags. Full-text search (FTS5 / worker). Trash view with restore and permanent delete. Automatic backups + restore. Global desktop capture shortcut (Tauri global-shortcut + small capture window). Activity history. Lazy workspace hydration (PERFORMANCE.md §1).

## Phase 3 — Productivity

Projects (milestones, progress roll-up from tasks), subtasks, recurring tasks, reminders, calendar (day/week/month), time blocking via drag, time tracking, customisable Home widgets and presets.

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
