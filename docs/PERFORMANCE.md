# Performance

## Targets (spec §10)

| Interaction | Target |
|---|---|
| Warm launch | < 750 ms |
| Cold launch | < 2 s |
| Common navigation | < 100 ms |
| Local query | < 50 ms |
| Search (ordinary workspace) | < 150 ms |
| Palette appearance | < 100 ms |
| Interaction frame rate | 60 fps (no long tasks > 50 ms during typing/scroll) |

## Reference machine

AMD Ryzen 5 5600G (6C/12T), 16 GB RAM, Linux 7.2 (Omarchy/Hyprland). Web measurements: Playwright Chromium headless shell 159, production build via `vite preview`. Desktop measurements: pending (WebKitGTK).

## Method

`tests/e2e/perf.spec.ts` generates **50,000 tasks + 10,000 pages** through the real UI (Settings → Data → Generate), then times user-level actions end-to-end (keypress → element visible). Numbers include Playwright round-trip overhead (~20–40 ms), so they overstate real latency slightly. Run: `npx playwright test perf`.

## Results — 2026-11-26, web build, IndexedDB

| Measurement | Result | vs target |
|---|---|---|
| Navigate to Anytime (40k open tasks, sorted) | 199 ms | ✗ (>100 ms) — sort of 40k rows on view entry |
| Open palette | 88 ms | ✓ |
| Palette fuzzy search over 60k titles | 80 ms | ✓ |
| Reload + load workspace (60k records) | 2,360 ms | ✗ (>2 s) |
| Rendered task rows in DOM | 42 | ✓ virtualised |
| Generate 60k records | 4.6 s | n/a (dev tool) |
| Initial JS (gzip) | ~148 KB (react 65 + radix 39 + app 45) | Acceptable; lazy chunks for Settings/Pages/Planned |

Ordinary workspaces (hundreds to a few thousand records) load and navigate well inside targets; the misses only appear at the 60k-record stress size.

## Phase 2 additions

| Measurement | Result |
|---|---|
| Full-text query over 10,000 pages × ~200 words (unit test, Node) | < 150 ms asserted; typically single-digit ms |
| Palette content search end-to-end (e2e) | results appear with the title matches, < 1 s including worker round trip |
| Editor chunk (TipTap + ProseMirror + nodes) | 168 KB gzip, lazy-loaded on first page open; startup bundle unchanged |
| 50k-task suite after Phase 2 | Anytime 223 ms · palette 109 ms · title search 96 ms · reload 2.36 s — unchanged within noise |

Index build cost on workspace load is paid in the worker, off the main thread.

## Phase 3 additions (2026-11-26, same machine, 50k tasks + 10k pages)

| Measurement | Before | After |
|---|---|---|
| Reload until the full 40k-task Anytime list is on screen | 2,360 ms | **297 ms** |
| Main-thread long tasks during reload | — | one ~190 ms (snapshot parse + first render), two ~55 ms reconcile blips |
| Background table read (off the critical path) | — | ~1.9 s |
| Navigate to Anytime | 223 ms | 232 ms |
| Palette open / title search | 109 / 96 ms | 92 / 97 ms |
| Main JS chunk (gzip) | 38 KB | 46.6 KB (Home widgets, sidebar projects) — graph, calendar, projects, editor are lazy chunks |

Remaining over-target item: entering Anytime with 40k open tasks (~230 ms, sort on view entry).

## Known limitations and plan

1. ~~Whole-workspace load at startup~~ — addressed by the snapshot (D-021). Original note: Phase 1 loads every record of the active workspace into memory. At 60k records this costs ~2.3 s on IndexedDB. Plan (Phase 2): load hot sets first (open tasks, page titles), hydrate the rest in the background, and move IndexedDB reads to a worker. On desktop, query SQLite per view instead of loading everything.
2. **View derivation on the main thread.** Filtering/sorting 50k tasks happens in `useMemo` on view entry (~100–150 ms). Plan: maintain per-view sorted indexes incrementally on commit, or derive in a worker.
3. **Palette entity search is a linear scan.** Fine at 60k titles today (≈5–10 ms of compute). Replace with FTS5 (desktop) / worker index (web) in Phase 2 for full-text content search.
4. Desktop (Tauri/WebKitGTK) numbers not yet recorded.

## Phase 5 additions (2026-11-27, same machine, 100k database records)

`tests/e2e/perf-db.spec.ts` generates a 100k-record database (Settings → Data → Developer) with currency, number, status, select, date, checkbox and a formula column; `tests/unit/perf-db.test.ts` times the query pipeline in Node.

| Measurement | Result |
|---|---|
| Per-database record index rebuild (100k) | 10 ms |
| Search 100k records (cold / cached text) | 77 ms / single-digit ms; 0.2–0.4 s end-to-end in the UI |
| Filter (checkbox + status) | 16 ms |
| Sort by formula (first / memoised) | ~200 / ~120 ms compute; 0.7 s end-to-end |
| Group by status (board) | 14 ms compute; 0.2–0.4 s end-to-end |
| Open the table from the list | ~0.4 s (1.2 s including `g a` navigation and chunk load) |
| Scroll to the end | 0.15 s, 31 rows in the DOM |
| Reload until the table shows 100k records | 1.4 s |
| 50k-task suite reload (regression check) | 287 ms (282 ms in Phase 4) |

Search reads a cached per-record text index (records are immutable objects, so a `WeakMap` per collection invalidates itself); numbers, dates and formulas are left out of search because formatting 100k of them per keystroke cost 4.3 s. Remaining over-target: sorting 100k records by a formula (~0.2 s of evaluation) and opening a 100k table (~0.4 s).

## Phase 6 additions (2026-11-30, same machine, 50k transactions)

`tests/e2e/perf-finance.spec.ts` generates 50k transactions (Settings → Data → Developer → Generate large finances).

| Measurement | Result |
|---|---|
| Finance overview (net worth, 12-month cash flow, categories, budgets) | 0.38 s |
| Transaction list (virtualised, 34 rows in the DOM) | 0.09 s |
| Search payees | 0.05 s |
| Insights, year view (all cards) | 0.9 s |
| Reload until the finance overview shows | 0.58 s |

The finance index (transactions by account, newest first, category list) is rebuilt once per change to transactions; people, learning and reference indexes follow the same per-table-version pattern. Insights recomputes when any source table changes; the year view is the slowest path (one pass over every source table).

## Practices in place

- Per-record subscriptions (rows) + per-table version counters (lists): an edit re-renders one row.
- Virtualised task and page lists (`@tanstack/react-virtual`, overscan 12–16).
- Route-level code splitting for Settings, Page, Pages list, Planned views.
- `useDeferredValue` for palette queries; result groups capped at 8.
- `contain: strict` on pane bodies; resize drags write a CSS variable and commit once on release.
- No polling, no network requests, no timers while idle (toast timers only while a toast is visible).
