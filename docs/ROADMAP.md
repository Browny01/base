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

Completed in the Phase 3 follow-up: areas (Workspace → Area → Project), roadmap across projects, portfolio across workspaces, project activity · task start dates, dependencies, Eisenhower matrix, multi-select batch editing · edit/delete one occurrence, this-and-following, or the whole series · ICS import/export and read-only ICS subscriptions (Google "secret iCal address", Outlook, iCloud) with per-calendar show/hide · Planner: day plan with workload vs free time, week plan with drag between days, year overview, focus sessions, end-of-day shutdown · drag-to-reorder Home widgets, Focus widget · desktop tray so reminders fire with the window closed.

Still outside Phase 3 (by design): two-way Google Calendar/CalDAV sync (needs OAuth app registration / credentials → Phase 7), task assignment to people (needs People, Phase 6), reminders in the *browser* build while the tab is closed (needs a push server), task templates beyond page templates.

## Phase 4 — Personal OS ✓

Goals: hierarchy (life vision → long-term → yearly → quarterly → monthly), quantitative (baseline → target) and qualitative goals, key results, check-ins kept as history, linked projects and habits, progress roll-up (metric → key results → sub-goals + linked projects), categories, statuses (incl. opportunity), motivation, alternative pathways, archive · Life roadmap across years, one lane per category · Habits: yes/no, count and duration; daily, specific weekdays or N× a week; targets, rest days, pause, archive, reminders, notes per day, streaks, 30/90-day consistency, year heatmap, back-filling, timers for duration habits · Routines: ordered steps with durations, step-linked habits, run mode with per-step countdown, templates (morning, evening, study, weekly review) · Journal: daily notes plus entries (free-form, gratitude, decision, achievement, lesson, personal milestone), daily prompts (custom list), mood and energy with a 30-day trend, private entries · Reviews: weekly/monthly/quarterly/yearly, one per period, with a live summary of completed tasks, milestones, projects, habit consistency, tracked time, goal progress and mood, insertable as text · Home: Habits, Goal progress, Journal, Week in review widgets.

Not in Phase 4: goal-to-goal dependencies (goals link to projects, whose tasks already support dependencies), time-allocation vs intended priorities (Insights, Phase 6), encryption of private entries (needs a key-management design; see SECURITY.md), habit reminders while Base is closed (desktop tray covers it; browser needs a push server).

## Phase 5 — Custom databases ✓

Databases (`g a`) with 21 property types: title, text, number, currency (integer minor units), date, date range, checkbox, select, multi-select, status (to-do / in progress / complete groups), rating, URL, email, person, files, relation, rollup, formula, progress, created time, edited time · Relations to other databases (two-way by default, optional one-item limit, self-relations) and to Base's own tasks, pages and projects · Rollups (count, unique, empty, sum, average, median, min, max, range, earliest/latest, checked, percentages) · Formulas in a restricted expression language with a live preview, reference and error messages · Eight views over the same records: table, board, list, gallery, calendar, timeline, chart (bar, line, donut), tree · Saved per view: filters (and/or, type-aware conditions incl. relative dates), multi-level sorts, grouping, visible properties and their order, column widths, footer calculations, conditional row colours, collapsed groups · Inline editing with spreadsheet keyboard (arrows, Tab, Enter, type-to-edit, copy/paste, delete to clear), bulk edit / duplicate / export / delete of selected rows, drag to reorder rows, columns, board cards and timeline bars · Record pages: properties (reorderable, hideable layout) plus a full block-editor body (links, backlinks, search, history) · Record templates · CSV import (new or existing database; types detected) and export (formula-injection safe) · Embedded and linked database views inside pages (`/database`, `/linked view`) · Starter databases (Reading list, Content calendar, Expenses) · Databases and records in the palette and trash.

Not in Phase 5: people as real contacts (person values are names until People, Phase 6), formula functions over related records (use rollups), per-view sharing/permissions (single user).

## Phase 6 — Additional modules ✓

People (`g e`): people and organisations in a virtualised table (Linear/Attio style), built-in and custom relationship categories, contact details, birthdays, meeting/call/email/message/note timeline with meeting-note pages, last contact, follow-up dates and notes, follow-up tasks, Follow-ups view, opportunities pipeline (drag between stages) that turns a won deal into a project, related projects/pages/skills via links · Learning (`g s`): skills, interests and research topics with current/target proficiency (0–5) and level history, priority, linked goal and projects, roadmap steps that generate practice tasks, practice list, study sessions (timers), research questions, notes pages; library of books, courses, articles, videos, podcasts and papers with status, progress, rating and notes; dashboard (focus by priority and gap, 14-day study chart, in progress, up next) · Finance (`g f`): accounts (everyday, savings, cash, credit, investment, property, loan) with opening balances and valuations, transactions (integer minor units, multi-currency with manual rates converted exactly via BigInt), transfers, business/personal split, project and person links, categories with suggestions, budgets per month, subscriptions/bills/income with due-date recording, savings goals, overview (net worth, cash flow, spending breakdown, net worth history), CSV import with column mapping and duplicate protection, CSV export · Resources (`g r`): drag-and-drop file uploads stored content-addressed (identical files once), links, code snippets, research notes, previews (images, PDF, video, audio, text), tags, collections, links to anything, search · Insights (`g n`): day/week/month/quarter/year reports of tracked time, tasks completed vs created, workload, project attention, goal progress, habit consistency, learning activity, money in/out, mood and energy; time allocation vs intended priorities by project, area, goal or skill; cards can be hidden · Cross-module: one `ref` relation engine for manual links between any entities; tasks can name a person and a skill; database Person values link to People contacts; weekly reviews include study time, money and conversations; Home widgets for follow-ups, learning and money; everything in the palette and trash.

Not in Phase 6: bank connections or automatic exchange rates (would send data out; rates are entered by hand), flashcards / spaced repetition, contact import (vCard → Phase 7 import), shared CRM (single user), OCR or full-text search inside PDFs.

## Phase 7 — Connectivity

Base 0.7 ships Notion, Obsidian, Markdown, CSV, ICS, vCard and legacy Base import, portable archives, Google Calendar and CalDAV connections, optional Supabase sync, a scoped local API and MCP service for Bridge, and optional BYO-key AI drafts. See [Connectivity](CONNECTIVITY.md) for supported formats, platform availability and provider setup.

## Phase 8 — Refinement

Profile startup, search and large workspaces. Resolve baseline browser failures, improve keyboard and screen-reader flows, audit security, and exercise recovery with attachments and offline sync conflicts. Add first-run workspace setup and sync status. Package, sign and notarize a private macOS beta. Verify signup email delivery before opening public signup.

## Base Memory — Desktop library

The desktop library, local search, approved memories, scoped MCP, export-based importers, and on-demand refresh from connected Google Calendar and CalDAV calendars are available. See [Memory formats and setup](MEMORY.md). Direct Outlook archives, scheduled and additional provider connections, and the mobile share sheet are follow-up work.

1. Import ChatGPT, Claude and MBOX archives into a local Library. Preserve conversation order, timestamps, sender labels and exact source references. Preview coverage and exclusions before import and make repeated imports idempotent.
2. Index imported text offline. Filter by source, collection, person and date. Open results in context. Promote selected evidence to a reviewed memory with citations and an optional review date, or link it to a Base page, task, project or decision.
3. Extend Base's local MCP service with separate, read-only grants to approved collections. Return bounded excerpts and citations. Enforce grants on search and direct reads, log access and revoke immediately. Keep the Library and its indexes outside existing workspace cloud sync by default.
4. Add source adapters in batches. Start with WhatsApp chat exports, selected iMessage exports, Apple Notes Markdown, calendar ICS and generic files. Validate archives for TikTok, YouTube, Instagram, X, LinkedIn and Pinterest, including which ones contain only saved links. Add Outlook archive support after validating PST and OLM samples. Add a browser clipper and, when mobile is available, a share-sheet entry point.
5. Add optional local semantic search once exact search is reliable. Use supported provider integrations for incremental refresh where available. Show import coverage and missing media per source.

## Daily planning and workspace improvements

- **Start my day** · Review overdue work, check today's calendar, pick three priorities and schedule them in Planner.
- **Saved searches across modules** · Save a query across tasks, pages, people or projects and pin it to Home or the sidebar.
- **Workspace health** · Find broken links, missing attachments and likely duplicate contacts. Preview individual repairs after an import.
- **Replan my week** · Compare schedules when time is lost or deadlines move. Respect events, dependencies, estimates and priorities. Preview changes before applying them as an undoable batch.

## Commitments and reviews

- **Commitment ledger** · Track promises from notes and messages with links to the person, project and evidence. Surface open promises in weekly review.
- **Decision replay** · Capture the reasoning and expected outcome for a decision, then revisit them alongside the actual outcome.
- **Life modes** · Temporarily adjust visible projects, habits, reminders and Home widgets for travel, exams or launches. Review deferred work when a mode ends.

## Phase 9 — Future

Mobile, collaboration, public API and plugins.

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
