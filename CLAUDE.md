# Base

Local-first personal and business operating system. React 19 + TypeScript + Vite; Tauri 2 + Rust + SQLite on desktop; IndexedDB in the browser.

Full product spec: `docs/PRODUCT.md`. Don't reload it unless the task needs product scope.

## Commands

- `npm run dev` — web app at http://127.0.0.1:1420
- `npm run desktop:dev` — Tauri desktop app (needs Rust + WebKitGTK on Linux)
- `npm run typecheck` · `npm test` (Vitest) · `npm run e2e` (Playwright, builds first)
- `cargo test --manifest-path src-tauri/Cargo.toml` — SQLite layer tests
- `node scripts/editor-shots.mjs <dir> [dark|light]` / `node scripts/phase3-shots.mjs` / `node scripts/phase3b-shots.mjs <dir> [dark|light]` / `node scripts/phase4-shots.mjs <dir> [dark|light]` / `node scripts/phase5-shots.mjs <dir> [dark|light]` / `node scripts/phase6-shots.mjs <dir> [dark|light]` (preview on localhost:1421) — drive the editor / projects, calendar, embeds, graph, Home for screenshots
- `node scripts/screenshots.mjs <dir>` — light/dark screenshots of key screens (needs `npx vite preview --port 1421` running)

## Layout

- `src/design/` — tokens (`tokens.css`), base + component CSS, React primitives (`ui/index.tsx`). Components consume tokens only.
- `src/app/` — shell (sidebar, tabs, panes, inspector, palette, capture), routes, module registry, shortcut registry, commands (`actions.ts`).
- `src/data/` — `StorageAdapter` interface + IndexedDB / SQLite (Tauri) / memory adapters; `store.ts` is the only write path (`commit` → optimistic apply → undo stack → ordered persistence).
- `src/domain/` — pure types and helpers (dates, ids, fuzzy). No React, no platform APIs.
- `src/modules/` — feature views. One folder per module. Block editor lives in `src/modules/pages/editor/` (TipTap 3).
- `src-tauri/` — desktop shell; `src/db.rs` owns the SQLite schema and migrations.

## Rules

- All writes go through `src/data/store.ts`. Never call an adapter from a view.
- New colours, sizes, durations → add a token in `src/design/tokens.css` first.
- New shortcut → add to `SHORTCUTS` in `src/app/shortcuts.ts` (feeds the handler, `?` dialog and hints).
- New palette/menu action → add to `getCommands()` in `src/app/actions.ts`.
- Page content changes go through `savePageDoc` (keeps link relations in sync). Never patch `doc` directly.
- Schema changes: add a new IndexedDB migration in `src/data/idb.ts` **and** a new SQLite migration in `src-tauri/src/db.rs`. Never edit a shipped migration.
- Playwright reuses a running preview on :1421 — run `npx vite build` first or tests hit stale code.
- Menus/popovers must stay above dialogs (`--z-dropdown` > `--z-dialog`); anything opened inside a dialog relies on it.
- Don't wrap button groups or several controls in `<label>`; it labels the first button. Use a div + span and `aria-label`s.
- Private journal pages (`page.private`) must stay out of search, palette, recents and Home lists.
- Database values: read computed values (formula, rollup, times) through `dbResolver()` / `useResolver()`, never by re-evaluating in a view; record body pages (`page.recordId`) stay out of the Pages list and sidebar.
- Money is integer minor units; parse with `parseMoney`, show with `formatMoney`, convert with `convert` (`src/domain/money.ts`). Never use floats for money.
- Manual links between any two entities use `linkEntities` / `refsOf` (`kind: "ref"` relations); show them with `LinksPanel`.
- Phase 6 modules share `src/modules/common/` (`modules.css`, `ui6.tsx`, `entities.tsx`, `MiniTasks.tsx`); base `.input` is full width, so inline rows must size inputs explicitly.
- Never add a CSS class that may collide with library internals (`.vlist` broke KaTeX); prefer specific names.
- Derived per-row data must come from a cached index (see `subtaskStats`), never a scan inside a row selector.
- Lists that can grow past a few hundred rows must be virtualised (`@tanstack/react-virtual`).
- Check rendered UI in light and dark before calling UI work done.
- Record decisions in `docs/DECISIONS.md`, status in `docs/PROGRESS.md`.

## Docs

ARCHITECTURE · DATA_MODEL · DESIGN_SYSTEM · UI_REFERENCES · MOTION · PERFORMANCE · ROADMAP · DECISIONS · PROGRESS · SECURITY · TESTING — all in `docs/`.
