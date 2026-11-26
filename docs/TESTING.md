# Testing

| Layer | Tool | Where | Run |
|---|---|---|---|
| Domain + store + adapters | Vitest (+ fake-indexeddb) | `tests/unit/` | `npm test` |
| End-to-end flows | Playwright (Chromium) | `tests/e2e/app.spec.ts` | `npm run e2e` |
| Large workspace timing | Playwright | `tests/e2e/perf.spec.ts` | `npx playwright test perf` |
| SQLite layer | `cargo test` | `src-tauri/src/db.rs` | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Visual inspection | Playwright screenshots | `scripts/screenshots.mjs` | `npx vite preview --port 1421 &` then `node scripts/screenshots.mjs <dir>` |

Playwright builds and serves the production bundle (`vite build && vite preview` on :1421). If a preview server is already running on 1421 it is reused — rebuild first or stop it, otherwise tests run against stale code.

## Covered now

- Fuzzy ranking, DST-safe date maths, id ordering.
- Store: seeding, persistence through adapter, undo/redo (memory + storage), undoing creation, soft delete, capture→task conversion, workspace isolation.
- IndexedDB: migrations, transactional writes, workspace index, 50k records.
- Task view queries (Today/Upcoming/Anytime/Someday/Logbook, session-kept completions, priority sort).
- E2E: boot without console errors; keyboard task flow with undo and reload persistence; palette search/navigation; capture→inbox→task; page autosave across reload; sidebar/inspector/split/tabs; workspace isolation; `?` dialog.
- SQLite: migrations idempotent across reopen, round-trip, upsert, delete, table allowlist.

## Gaps (next)

Visual regression baselines (after the design settles), keyboard-only navigation audit with axe, reduced-motion snapshot, desktop (WebKitGTK) e2e via tauri-driver, backup/restore tests (Phase 2), migration tests across IndexedDB versions once v2 exists.
