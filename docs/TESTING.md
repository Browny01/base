# Testing

| Layer | Tool | Where | Run |
|---|---|---|---|
| Domain + store + adapters | Vitest (+ fake-indexeddb) | `tests/unit/` | `npm test` |
| End-to-end flows | Playwright (Chromium) | `tests/e2e/app.spec.ts` | `npm run e2e` |
| Large workspace timing | Playwright | `tests/e2e/perf.spec.ts` | `npx playwright test perf` |
| SQLite layer | `cargo test` | `src-tauri/src/db.rs` | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Visual inspection | Playwright screenshots | `scripts/screenshots.mjs` | `npx vite preview --port 1421 &` then `node scripts/screenshots.mjs <dir>` |

Playwright builds and serves the production bundle (`vite build && vite preview` on :1421). If a preview server is already running on 1421 it is reused — rebuild first or stop it, otherwise tests run against stale code.

## Covered now (Phase 4)

- Unit (`phase4.test.ts`): habit streaks (daily, weekdays, N× a week, rest days, paused, quantities, back-filled days, today in progress), 30-day consistency, tap cycling; goal metric ratios (incl. decreasing), roll-up through key results, sub-goals and projects, descendant guard; review periods, previous period, prompts; store: goal hierarchy following project tasks, check-ins, delete + undo, habit logging and undo, duration timers, routines logging habits in one undo step, one review per period, period summary, backup round-trip with remapped ids (incl. routine step habit ids).
- E2E (`phase4.spec.ts`): goal tree + key results + check-in + roll-up + linked project + life roadmap; habits tap/count, streak survives reload, routine logs linked habit; habit detail heatmap and settings; journal entries, privacy (palette and pages list) and mood; weekly review summary + insert + one-per-week; Home Personal preset.
- Visual: `node scripts/phase4-shots.mjs <dir> [dark|light]`.

## Covered (Phase 3 completion)

- Unit (`phase3b.test.ts`): ICS parse (TZID across DST, RRULE/UNTIL/BYDAY, EXDATE, RECURRENCE-ID, all-day spans, cancelled), export folding + round-trip, recurrence until/count/exdates, availability and workload maths, occurrence edits (this / following) with undo, deletes, dependency index + cycle refusal, ICS import, subscription refresh keeping ids by UID and recording errors, portfolio across workspaces, areas through backup, focus sessions.
- E2E (`phase3b.spec.ts`): bulk edit, matrix drag, dependencies, planner day + shutdown into daily note, planner week drag + year, single-occurrence edit, subscription via stubbed feed + hide + export, areas + roadmap + all workspaces, Home widget drag + focus.
- Visual: `node scripts/phase3b-shots.mjs <dir> [dark|light]`.

## Covered (Phase 2.5/3)

- Unit: recurrence (intervals, weekdays, month-end clamping, leap years, DST ranges), link-preview parsing and YouTube URLs, graph building/orphans, calendar helpers (weeks, month grid, overlap packing, DST-stable recurring events, multi-day all-day), recurring completion + undo, page versions, daily notes, aliases, project progress, subtask index, timers, synced blocks, snapshot load + reconcile keeping concurrent edits, backup round-trip of projects/milestones/events/home layout.
- E2E (`planning.spec.ts`): projects with keyboard, calendar drag-create + task drop + month + reload, recurring task, daily note + Home layout persistence, columns/YouTube paste/bookmark fallback/version history, graph + orphans filter, timer badge.
- Rust: v3 tables, page versions, cache read/write, URL/IP validation for fetches.
- Visual: `node scripts/phase3-shots.mjs <dir> [dark|light]`.

## Covered (Phase 2)

- Document helpers: text projection, links, headings, plain-text conversion, link remapping.
- Search index: tokenising with diacritics, AND + prefix semantics, title weighting, updates/removals, snippets, 10k-document timing.
- Store: link-relation diffing, self-links, unlinked mentions, subtree trash/restore (incl. orphan lift), purge with relations, tags, backup → restore with remapped ids and intact links/tags/parents, export → import round trip, invalid file rejection, activity logging.
- E2E (`knowledge.spec.ts`): slash/markdown blocks persist across reload, `[[` link → backlink in inspector, trash with subpages → restore → permanent delete, palette full-text search, tags, backup now → restore.
- Rust: attachments (content-addressed, id validation), activity ordering, backup metadata, safe ids.
- Visual: `node scripts/editor-shots.mjs <dir> [dark|light]` drives the editor and captures link picker, slash menu, editor, bubble menu, backlinks and search.

## Covered in Phase 1

- Fuzzy ranking, DST-safe date maths, id ordering.
- Store: seeding, persistence through adapter, undo/redo (memory + storage), undoing creation, soft delete, capture→task conversion, workspace isolation.
- IndexedDB: migrations, transactional writes, workspace index, 50k records.
- Task view queries (Today/Upcoming/Anytime/Someday/Logbook, session-kept completions, priority sort).
- E2E: boot without console errors; keyboard task flow with undo and reload persistence; palette search/navigation; capture→inbox→task; page autosave across reload; sidebar/inspector/split/tabs; workspace isolation; `?` dialog.
- SQLite: migrations idempotent across reopen, round-trip, upsert, delete, table allowlist.

## Gaps (next)

Visual regression baselines (after the design settles), keyboard-only navigation audit with axe, reduced-motion snapshot, desktop (WebKitGTK) e2e via tauri-driver, backup/restore tests (Phase 2), migration tests across IndexedDB versions once v2 exists.
