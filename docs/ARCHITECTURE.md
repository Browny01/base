# Architecture

A modular monolith: one TypeScript codebase renders both the web app and the Tauri desktop app. Platform differences live behind adapters.

```
┌──────────────────────────── React UI ─────────────────────────────┐
│ app/shell (sidebar · tabs · panes · inspector · palette · capture) │
│ modules/* (home · tasks · inbox · pages · settings · …)            │
│ design/* (tokens · primitives)                                     │
├───────────────────────────── State ───────────────────────────────┤
│ state/ui.ts   per-device UI state (zustand + localStorage)         │
│ data/store.ts workspace data: Maps + versions, commit/undo, writes │
├────────────────────────────── Domain ─────────────────────────────┤
│ domain/*  types, dates, ids, fuzzy — pure, platform-free           │
├────────────────────── StorageAdapter interface ───────────────────┤
│ IndexedDbAdapter (web) │ TauriSqliteAdapter (desktop) │ Memory     │
│                        │   └─ src-tauri/src/db.rs (rusqlite, WAL)  │
└────────────────────────┴───────────────────────────────────────────┘
```

## Responsibilities (spec §32)

| Responsibility | Where | Status |
|---|---|---|
| Application shell | `src/app/` | Phase 1 ✓ |
| Design system | `src/design/` | Phase 1 ✓ |
| Domain modules | `src/modules/`, `src/domain/` | Tasks, pages, inbox (basic) |
| Data persistence | `src/data/`, `src-tauri/src/db.rs` | Phase 1 ✓ |
| Search engine | `src/domain/fuzzy.ts` (titles), `src/domain/search.ts` + `src/data/search.worker.ts` (full text) | Phase 2 ✓ |
| Relationship engine | `relations` table; link diffing in `savePageDoc` | Phase 2 ✓ (links, tags) |
| Analytics engine | — | Phase 6 |
| Sync engine | Optional Supabase Auth, Postgres and Storage (`src/data/cloudSync.ts`) | Revision-checked offline workspace sync |
| Integration layer (API, MCP, Bridge) | Tauri commands; `src-tauri/src/agents/` (Agent API + MCP for coding agents); `bridge.rs` and `memory.rs` (loopback Bridge and collection-scoped Memory MCP) — all off by default | Agent board ✓; Bridge ✓; provider credentials in macOS Keychain, scoped local access |
| Platform adapters | `src/data/{idb,tauri,memory}.ts` | Phase 1 ✓ |
| Native services | `src-tauri/` | DB, backup files, single-instance `--capture`, global shortcut |
| Editor | `src/modules/pages/editor/` | TipTap 3; custom nodes: wikiLink, callout, attachment image; slash + link suggestions; drag handle |

## Data flow

1. A view calls a domain action (`createTask`, `patchRecord`, …) in `data/store.ts`.
2. `commit()` applies the change to in-memory Maps immediately (optimistic), bumps the table version, pushes an undo batch.
3. Persistence is queued on a single promise chain, so writes reach storage in order. One batch = one storage transaction per table.
4. Components re-render by subscription: rows select one record by id; lists select a version number and derive rows in `useMemo`.

Failure handling: a failed write shows a toast and logs; the in-memory state is kept so no typing is lost. (A durable retry queue is planned alongside sync.)

## Startup

`switchWorkspace` reads the workspace snapshot (one value) and paints; it then reads every table and reconciles, keeping records committed in the meantime (`touchedSinceCache`). `whenHydrated()` resolves when the tables have been read. See D-021.

## Navigation model

No URL router. Each **tab** holds its own history stack of typed `Route`s (`src/app/routes.ts`). Up to two **panes** (split view) each show a tab. This mirrors desktop apps, preserves per-tab back/forward and keeps navigation synchronous. Web page links resolve after hydration when the workspace is available locally.

## Technology choices

| Choice | Why | Alternatives considered |
|---|---|---|
| React 19 + TS + Vite 8 | Spec default; mature; same code for web + Tauri | Solid (smaller, but ecosystem for editors/virtualisation thinner) |
| Tauri 2 | Small native shell, Rust for storage and native services | Electron (heavier, ~10× memory) |
| Plain CSS + tokens (no Tailwind) | Tokens are the single source of truth; component CSS reads like the design spec; zero runtime | Tailwind v4 — viable, but utility soup made it easy to bypass tokens in the old codebase. Revisit if velocity suffers. (DECISIONS D-004) |
| Radix primitives | Accessible menus, dialogs, tooltips; unstyled | Ark, React Aria |
| Zustand | Small, selector-scoped subscriptions | Jotai, Redux |
| TanStack Virtual | Virtualised lists/tables | react-window |
| lucide-react | Consistent stroke icon set | Phosphor |
| Inter Variable (bundled) | Spec suggestion; works offline | System fonts |
| TipTap (Phase 2) | ProseMirror-based, extensible blocks, Yjs-compatible for later collaboration | Lexical, BlockNote |
| TanStack Query | **Not adopted.** There is no server; local data is synchronous in memory. | — |
| Motion for React | **Deferred.** CSS covers Phase 1. Adopt for drag-reorder/layout animation in Phase 2–3 if needed. | — |

## Web storage evaluation (spec §32)

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **IndexedDB** | Universal, durable, async, no extra download | No SQL, no FTS, manual indexes, slower bulk reads | **Phase 1 choice** — safest compatibility |
| SQLite WASM + OPFS | Same SQL/FTS5 as desktop; fast | ~1 MB WASM; OPFS sync access handles require a worker and cross-origin isolation for some VFS; Safari support improving but uneven; only one tab can hold the DB (needs leader election) | Re-evaluate in Phase 2 when FTS is needed; keep behind the same adapter |

Persistence: the web adapter calls `navigator.storage.persist()` so browsers are less likely to evict data. Browsers can still clear site data; the JSON export is the recovery path until backups land (Phase 2).

## Desktop

- `src-tauri/src/db.rs`: SQLite (bundled), WAL, `user_version` migrations, table allowlist, bound parameters, one transaction per batch.
- DB file: `<app data dir>/base.sqlite3` (Linux: `~/.local/share/app.base.os/`).
- Window: overlay title bar on macOS (shell reserves traffic-light space), native decorations elsewhere.
- Local server: only the Agent API (`src-tauri/src/agents/`), off by default, loopback unless you choose the tailnet address (SECURITY.md, DECISIONS D-058–D-064). The agent board keeps its own SQLite file `<app data>/agents/agents.sqlite3`, separate from the workspace database.

## Prepared for later

- **Relationships**: generic `relations` table (DATA_MODEL.md) so any entity can link to any other without per-feature sync logic.
- **Search**: adapter gains `search(query, filters)`; desktop uses FTS5, web uses a worker-built index.
- **Sync**: records already carry stable sortable ids, `updatedAt` and soft-delete `deletedAt`, which is what last-writer-wins record sync needs. Documents will use CRDTs (Yjs) only where collaboration requires it.
- **Bridge / MCP**: the command registry and store actions are the future API surface; an MCP server will call the same actions with scoped tokens and an approval queue.
