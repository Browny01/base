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

**D-021 · Fast startup from a per-workspace snapshot.** IndexedDB deserialises 50k small records in ~1.65 s. Base now paints from one cached JSON snapshot (~270 ms), then reads the tables in the background and reconciles; records edited in between win. The snapshot is rewritten after a load and when the window is hidden, never during typing. Tables stay the source of truth.

**D-022 · Link previews are fetched by the desktop shell, parsed in TypeScript.** One parser (pure, tested) for both builds; Rust only fetches with strict limits. Thumbnails/favicons are stored as attachments, so pages never load remote images. The browser build tries a direct fetch and falls back to editable fields.

**D-023 · YouTube embeds are click-to-load.** A local thumbnail and title are shown; the `youtube-nocookie.com` iframe loads only on play. Desktop CSP allows only that frame origin.

**D-024 · Projects own a brief page.** The brief is an ordinary page (`projectId` set), so it gets the editor, links, versions and search for free. Project pages are hidden from the sidebar tree and listed in the project's Documents tab.

**D-025 · Recurring tasks materialise one instance at a time.** Completing creates the next task; history stays as completed tasks. Recurring *events* expand virtually in the visible range.

**D-026 · Home layout is stored on the workspace record**, so each workspace has its own dashboard and it travels with backups.

**D-027 · Calendar overlays via ICS, not provider APIs.** Read-only ICS subscriptions cover Google, Outlook and iCloud without OAuth apps or stored credentials. Two-way sync is Phase 7.

**D-028 · Occurrence edits use exception dates + split series.** "This event" adds an EXDATE to the series and creates a standalone event (`seriesId`, `originalDate`); "this and following" ends the series (`until`) and starts a new one. Maps directly onto RFC 5545 for export.

**D-029 · Planner capacity = estimates vs free working minutes.** Free time is working hours minus merged timed events (task time blocks excluded, they are the plan). Unestimated tasks count as 30 minutes and are flagged, so the number is never silently optimistic.

**D-030 · Dependencies are relations (`kind: blocks`).** Same engine as links and tags; a cached index answers "blocked by" per row; cycles are refused on creation.

**D-031 · Menus and popovers stack above dialogs.** `--z-dropdown`/`--z-popover` sit above `--z-dialog` because menus open from inside dialogs (Repeat picker, tags).

**D-032 · Desktop keeps running in the tray by default** so reminders, focus timers and calendar refresh work with the window closed; one setting turns it off.

**D-033 · Journal entries and reviews are pages.** A `journalKind` (+ `journalDate`, `mood`, `energy`, `private`) on an ordinary page gives entries the editor, links, backlinks, versions, attachments and search without a second document model. Daily notes count as daily entries.

**D-034 · Reviews compute their summary live and snapshot on request.** The review page shows what happened in its period from existing records (no copies, no AI). "Insert summary" appends a text snapshot through the editor so the review keeps a record even if the data later changes.

**D-035 · Habit logs are one row per habit per day** (`habitLogs`), so a year of a daily habit is 365 small rows, indexed in memory by habit and date and cached per table version. Streak rules (rest days per week, weekly targets, paused days, in-progress today) live in one pure function.

**D-036 · Goal progress is derived, never stored.** Achieved = 100%; otherwise metric, else key results, else the mean of sub-goals and linked projects. Check-ins are the history; the metric holds only the current value. Deleting a goal lifts its sub-goals and unlinks projects and habits in one undoable step.

**D-037 · "Private" means hidden, not encrypted.** Private entries are excluded from the search index, palette, recents, the Pages list and Home, and blurred in the Journal. The UI and SECURITY.md say plainly that they are not encrypted.

**D-038 · Databases store properties, views and templates on the collection; records in one `dbRecords` table.** Values are a JSON map keyed by property id, so renaming a property touches one record and adding one costs nothing per record. All views read the same records; a view is only configuration (filters, sorts, group, visible order, widths, aggregates, colours).

**D-039 · Computed values are derived, never stored.** Formulas, rollups and created/edited times are resolved by a memoising resolver rebuilt when collections, records, tasks, pages or projects change (or once a minute for `now()`). Cycles resolve to an error, not a hang.

**D-040 · Formulas are a small interpreted language, not JavaScript.** Tokenise → parse to an AST → interpret; no `eval`/`Function`, no property access, assignment or loops, a 4,000-character cap, a nesting cap and a step budget. Functions are a fixed allowlist.

**D-041 · Relations to other databases are two-way by default** (a reverse property is created on the target and both sides are updated in the same commit); relations to built-in tasks, pages and projects are one-way. Dead links (deleted records) are ignored on read rather than rewritten.

**D-042 · A record's body is a page with `recordId`, created on first use.** It gets the block editor, links, backlinks, history and search; it's hidden from the Pages list and sidebar and opens as the record. 100k imported rows create no pages.

**D-043 · Currency values are integers in minor units** with a currency code on the property; sums and sorts never drift. CSV export writes plain numbers and ISO dates so a file re-imports cleanly, and prefixes cells that start with `= + - @` (non-numeric) with `'` to block spreadsheet formula injection.

**D-044 · Phase 6 modules are typed tables, not custom databases.** People, interactions, opportunities, skills, library items, accounts, transactions, budgets, recurring items, savings goals and resources each get a table (schema v8). Finance maths, follow-up logic and learning progress need typed fields and invariants a generic database can't enforce; custom databases can still point at the same work through relations and links.

**D-045 · One `ref` relation for manual links between any entities.** Resources ↔ projects, people ↔ pages, skills ↔ goals and the rest go through the existing relations table with `kind: "ref"`, indexed both ways once per table version. Structural links stay as fields (`orgId`, `skillId`, `assigneeId`, `accountId`) where the module needs them for queries.

**D-046 · Money stays in integer minor units; conversion is BigInt with one rounding.** Input is parsed from the string (never via floats), decimal separators are detected (`1.234,56` / `1,234.56`), and conversion multiplies by a decimal-string rate scaled to 10¹², rounding half away from zero once. Amounts without a rate are left out of totals and the UI names the missing currency instead of guessing.

**D-047 · Exchange rates are entered by hand.** Base 0.7 also offers a user-initiated lookup and separate Apply action.

**D-048 · Transfers are two linked transactions** (`transferId` both ways, category "Transfer"), excluded from income, spending and budgets but counted in balances. Editing one side keeps the other's date and mirrored amount in step; deleting one deletes both.

**D-049 · CSV imports carry a fingerprint** (`date|amount|payee|n`, where n counts identical rows in the same file) per account, so re-importing an overlapping bank export adds only new rows.

**D-050 · Recurring items are recorded on request, not silently.** Due occurrences are listed and recorded as transactions when you choose "Record", which moves the next date on in the same undo step. Nothing writes money records in the background.

**D-051 · Resources reuse content-addressed attachments.** Files are stored by SHA-256; adding identical bytes again points to the existing resource instead of copying. Previews render images, video, audio, PDFs (browser viewer, blob URL with the stored PDF type) and text as text; HTML is never rendered.

**D-052 · Insights show recorded facts only.** No productivity scores. Time allocation shares are of all tracked time in the period, with "not linked" time shown separately so it doesn't inflate the rest; intended shares are per workspace and don't have to add to 100%.

**D-053 · Database Person values stay names, matched to People by exact name.** No migration of existing values; matching names become links and the picker suggests contacts and can add one. Renaming a contact doesn't rewrite old values.

**D-054 · Desktop TLS uses rustls with aws-lc-rs and hybrid X25519MLKEM768.** reqwest is built with `rustls-tls-manual-roots-no-provider` and `net.rs` supplies the `ClientConfig` (aws-lc-rs provider, `prefer-post-quantum`, bundled WebPKI roots). Servers without ML-KEM still negotiate X25519/P-256, so nothing breaks; a unit test asserts the group order and an ignored live test checks a real handshake. Cost: aws-lc-sys compiles C (cmake + a C compiler on build machines). ring left the tree.

**D-055 · Fetches may not hop from public to private addresses.** A connect-time DNS resolver filter plus a literal-IP redirect check apply unless the address the user typed was itself private (LAN calendars keep working). Image URLs taken from fetched pages are always public-only.

**D-056 · No cryptography is added for its own sake.** The app has no tokens, signatures or encrypted storage, so there is nothing to migrate to ML-DSA/ML-KEM except TLS key exchange. Encryption at rest is a feature decision (key management, recovery, migration of existing data), recorded as a recommendation in SECURITY.md rather than shipped in a hardening pass.

**D-057 · External links go through `openExternal`** (`http(s)` only). The web build gets a CSP meta tag with the inline theme script allowed by hash.

**D-058 · Agent board (Bodo-style), plan (2026-12-08).** (Numbering starts at D-058 because D-054–D-057 are PR #14's security/PQC decisions.) A new **Agents** module modelled on Bodo (MIT, github.com/brijr/bodo; ideas re-implemented, no code copied). Scope, in order: (1) Rust data layer, (2) board UI, (3) read-only T3 watcher + `t3` CLI relay, (4) opt-in loopback Agent API (`/llms.txt`, MCP `/mcp`, `/api/*`, SSE), (5) tests; then remote machines, Tailscale-aware Connect dialog, overlap warnings, `to` handoffs, signed callbacks and topic-only notifications. Out of scope (follow-ups): PWA/mobile client, push, the Go `tsnet` proxy, `t3 thread start` kick-offs and a `base_t3` MCP tool.

**D-059 · Agent board data lives in its own SQLite file, owned by Rust.** `<app data>/agents/agents.sqlite3` (dir 0700, file 0600 on Unix) with its own `user_version` migrations in `src-tauri/src/agents/store.rs`. Agents write to it through the API while the window may be closed, so it can't live in the workspace store; it is machine-level (not per workspace) and stays out of workspace backups. The UI reads and writes it only through `src/data/agents.ts` (Tauri commands); views never call `invoke` directly. The browser build shows an honest "desktop only" state.

**D-060 · One `posts` table, Bodo's states.** `working · needs-you · blocked · todo · done · note`. Needs you = open `needs-you`/`blocked` posts + T3 pending requests + T3 workflow questions. Your tasks = open `todo` posts (quiet: no notification). Updates = `done`/`note` posts and resolved questions. Replies are rows in `replies`; every reply, handoff (`to`) or checked-off task appends to an `events` log that feeds `/api/inbox`, SSE and long-polls.

**D-061 · T3 integration is read-only plus the `t3` CLI.** `~/.t3/userdata/statev2.sqlite` (or `$T3CODE_HOME`) is opened with `SQLITE_OPEN_READ_ONLY` and `PRAGMA query_only`; the reader checks the tables/columns it needs first (verified against T3 v0.1.15) and reports "unsupported schema" instead of failing. Replies go back with `t3 thread send <id> -` (message on stdin, argument array, no shell), `t3 thread show <id> --json` and `t3 workflow signal --run … --wait …`; ids are validated before spawning.

**D-062 · Agent API: off by default, loopback first.** A hyper 1 HTTP/1.1 server (hyper/hyper-util/http-body-util were already in the lock file via reqwest) on `127.0.0.1:3737`, started from Settings → Agents. Binding another address (e.g. the tailnet IP) is a separate explicit choice. A 256-bit bearer token is generated at first use and stored in `<app data>/agents/secrets.json` (0600; Base has no keychain integration yet, SECURITY.md). Requests that are not from loopback, or that carry proxy headers (`X-Forwarded-For`, `Tailscale-User-*`, as `tailscale serve` adds), must send the token; comparison is constant time (`subtle`). Host must be an IP, a single-label name, `*.ts.net`, `*.local` or `*.localhost`; any `Origin` must match the Host; `Sec-Fetch-Site: cross-site` is refused. Bodies are capped (64 KB; 12 MB for `POST /api/posts` and MCP calls, which may carry up to 4 screenshots of 2 MB each as base64), text fields, choices, touches and images are capped and validated.

**D-063 · Outbound calls (remote machines, callbacks) go through `agents/outbound.rs`.** User-entered machine URLs may point at the tailnet (`100.64.0.0/10`, `*.ts.net`) but never loopback, link-local or metadata addresses; agent-supplied `callbackUrl`s must be `https` or a tailnet address and never private/loopback. DNS is resolved once, checked, and pinned for the request; redirects are off. `outbound::client()` uses the same rustls config as `net.rs` (aws-lc-rs, hybrid X25519MLKEM768, D-054).

**D-064 · New direct Rust dependencies: `aws-lc-rs`, `subtle`.** Both already compiled into the app (rustls); `aws-lc-rs` gives the token RNG, SHA-256 and HMAC-SHA256 (Standard Webhooks signatures) through its ring-compatible API, so `ring` stays out of the tree (D-054), `subtle` the constant-time token comparison (ring's own is deprecated). `hyper`, `hyper-util` and `http-body-util` are promoted from transitive to direct dependencies with only the `server`/`http1` features added. No new npm packages.

**D-013 · Example workspaces are not seeded.** First run creates one "Personal" workspace with a welcome page and three starter tasks. Business workspaces (Systemly, Bridge, …) are created by the user.

## Account sync

Use Supabase Auth, Postgres and private object storage. SQLite and IndexedDB remain the offline stores. Sync is an opt-in per workspace, with revision-checked writes and three-way record merges. macOS sessions live in Keychain. See [account sync](SYNC.md).

## Phase 7 connectivity

Portable ZIPs package the existing restorable JSON with Markdown and content-addressed files. Google and CalDAV credentials stay at the native Keychain boundary. The local Bridge API supports a single revocable, workspace-scoped grant, and proposed writes go back through the Base store upon approval. AI returns a draft from explicit input. These integrations require no new paid services.
