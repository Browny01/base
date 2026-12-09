# Progress

## 2026-12-08 — Agent board (Bodo-style)

**New:** Agents module (`g m`, palette "Open agent board"): one screen for coding agents. Header headline ("3 waiting on you") with running / failed / tasks / done-today chips and a repo filter; **Needs you** (agent questions, T3 approvals and user-input requests, T3 workflow questions, other machines' questions; longest-waiting first; numbered one-tap answers with a Recommended tag, multi-select, free-text reply, Later, Dismiss, screenshots, overlap warnings); **Your tasks** (+ Task, check off) and a "Leave a note for your agents" box; **In progress** (running T3 threads, failed runs in the last 24 h, agents' working posts, PR chips); **Updates** grouped by day. Keys: j/k, 1–9 answer (sent after 6 s, Z undoes), r reply, e done, o/Enter open, t task, c note. Settings → Agents: Agent API switch (off by default), listen on this machine or the tailnet address, port, bearer token copy/rotate, desktop alerts, other machines. Connect dialog with the copyable "use Base" instruction, the MCP command and an optional `tailscale serve` command to run yourself.

Rust (`src-tauri/src/agents/`): board SQLite file, T3 read-only reader (`~/.t3/userdata/statev2.sqlite`, schema-checked, degrades to "T3 not found"/"unsupported"), replies through the `t3` CLI (argument arrays, validated ids), Agent API (`/llms.txt`, Streamable-HTTP MCP `/mcp` with `base_read`/`base_post`/`base_reply`, `/api/posts`, `/api/inbox`, SSE `/api/events`), hub polling for other machines (asleep quietly), handoffs (`to`), Standard Webhooks callbacks with SSRF-safe outbound, desktop alerts with repo + topic only.

**Verified:** `cargo test --lib` 65 passed, `cargo clippy --all-targets` clean; `npm test` 153 passed (9 new in `agents.test.ts`); `npx playwright test tests/e2e/agents.spec.ts` 3 passed (board driven through a mocked Tauri bridge); `npm run build` clean. Board, Connect dialog and Settings → Agents checked in light and dark.

**Limitations / follow-ups:** no PWA/mobile client, no push, no Go `tsnet` binary (out of scope). Secrets live in a 0600 file, not the OS keychain (Base has no keychain code yet). Replies to another machine's T3 threads and its screenshots aren't relayed. Starting new T3 threads from the board isn't built. The desktop app wasn't relaunched against a live T3 install in this change; the T3 reader is tested against a fixture with the real schema.

## 2026-11-30 — Phase 6: people, learning, finance, resources, insights

**New:** People (`g e`) with People / Organisations / Follow-ups / Pipeline tabs; person page with timeline logging, meeting-note pages, follow-up date/note/tasks, opportunities (value, stage, close date, make project), organisation members, details, categories (built-in + custom), related links and change log. Learning (`g s`) dashboard, skills & interests table (level dots set inline), library with status/type filters and an item dialog; skill page with proficiency + history, roadmap → practice tasks, practice list, study sessions, resources, research questions and a notes page. Finance (`g f`) overview with business/personal scope, transactions (add expense/income/transfer inline, edit dialog, search, account/category filters, export), budgets per month, recurring (record due), accounts & settings (types, opening balance, valuations, savings goals, base currency, manual rates), CSV import dialog. Resources (`g r`) grid/list with drag-and-drop, upload, links, snippets, notes, collections, tags, starred; detail page with previews, metadata and links. Insights (`g n`) with ten cards and a priorities dialog. Tasks: Person and Skill fields. Databases: Person values link to People and can add a contact. Reviews: learning, money and people lines. Home: Follow-ups, Learning and Money widgets (in the Personal and Business presets). Palette: people, skills, library items, resources and new commands. Trash: people, opportunities, skills, library items, resources and accounts (an account restores with its transactions). Settings: "Generate large finances" (50k transactions).

**Fixed in review:** net worth history counted accounts in months before they existed; chart labels overlapped in narrow cards; inline-row inputs stretched to full width (the base `.input` is 100% wide); two inputs on the person page shared the label "Summary"; sidebar Recent kept an old resource title after a rename; the pipeline's last column was cut off at 1440 px.

**Verified:** 144 unit tests (20 new: exact money parsing/conversion, finance maths, CSV planning, insights periods and allocation, people/learning helpers, store flows, backup remapping of every new reference), 50 e2e tests (5 new + a 50k-transaction timing), 6 Rust tests (schema v8). At 50k transactions: finance overview 0.38 s, transaction list 0.09 s (34 rows in the DOM), search 0.05 s, Insights year view 0.9 s, reload to overview 0.58 s. Screenshots of every new screen in light and dark.

**Limitations:** exchange rates are manual. Database Person values are names matched to contacts, so renaming a contact doesn't rename old values. PDF preview uses the browser's viewer (WebKitGTK on Linux may show a download prompt instead). Desktop app not relaunched this phase; the v8 SQLite migration is covered by the Rust tests.

## 2026-11-27 — Phase 5: custom databases

**New:** Databases (`g a`): list with record counts, New database, Import CSV, three starters. Database page: view tabs (add, rename, duplicate, change layout, delete), search, Filter, Sort, Group, Properties, Layout (date/cover/parent/chart settings and conditional colours), New (with templates), and options (details, templates, import/export CSV, delete). Table: virtualised rows, sticky header/title/footer, resize and drag columns, header menu (rename, type, options, sort, filter, hide, delete), keyboard grid (arrows/Tab/Enter/type-to-edit/Space/Delete/⌘C/⌘V/Shift+Enter to open), row selection with Shift ranges and a bulk bar, footer calculations, grouped sections, manual row order. Board (drag between columns and within), list, gallery (image covers), calendar (drag to reschedule, add on a day), timeline (drag to move, drag the end to resize, zoom), chart (bar/line/donut, count/sum/average), tree (self-relation parent, drag to re-parent). Record page: properties with reorder/hide layout, block-editor body, Save as template, duplicate, delete. Relations two-way with built-in tasks/pages/projects as targets; rollups; formula editor with live preview. Embedded/linked views in pages. Palette: databases and record titles; New record in any database. Trash: databases and records.

**Fixed in review:** chart bars reused the toolbar's class name (`.db-bar`) and painted the whole toolbar accent blue; the first keys typed after Tab were lost because focus briefly left the grid; the reverse side of a new relation wasn't visible in the other database's table; search formatted every value of every record (4.3 s at 100k → 77 ms with a cached text index); filters recomputed "today" per record (233 → 16 ms at 100k); the timeline opened scrolled past records earlier this month.

**Verified:** 124 unit tests (21 new + a 100k-record query budget), 44 e2e tests (6 new + a 100k-record UI timing), 6 Rust tests (schema v7). At 100k records: open table ~0.4 s from the list (1.2 s including navigation and chunk load), search 0.2–0.4 s end-to-end, sort by a formula 0.7 s, board 0.2–0.4 s, scroll to the end 0.15 s, reload 1.4 s, 31 rows in the DOM. The 50k-task suite is unchanged (reload 287 ms). Screenshots of every view, the formula editor, a record page and an embed in light and dark.

**Limitations:** person values are names, not contacts, until People (Phase 6). Sorting by a formula over 100k records takes ~0.2 s of compute. Desktop app not relaunched this phase; the v7 SQLite migration is covered by the Rust tests.

## 2026-11-26 — Phase 4: personal OS

**New:** Goals (`g l`): goal tree with progress rings, sub-goals inline, Goals / Life roadmap toggle, In progress / All / Archived. Goal page: level, status, category, parent, dates, measure (baseline/current/target/unit), key results, sub-goals, linked projects (or "New project for this goal"), linked habits, motivation, alternative pathways, notes, check-ins with history, change log.
Habits (`g b`): Today grid (7 days, tap any day, count/duration progress rings, streak, 30-day rate), All habits table, Routines. Habit page: stats, year heatmap, settings (type, target, schedule, rest days, reminder, category, goal), last 14 days with values and notes, timer for duration habits. Routines: templates, editor (steps, minutes, linked habit, reorder), runner with step countdown; finishing logs linked habits.
Journal (`g j`): today's prompt, mood/energy for today with a 30-day trend, entries by month (daily notes, entries, reviews), private entries blurred. "New entry" menu for six entry types and weekly/monthly/quarterly/yearly reviews. Journal pages show mood, energy and a private toggle; reviews show a live summary and "Insert summary".
Home: Habits, Goal progress, Journal and Week in review widgets; Personal and Weekly review presets use them. Palette: goals and habits searchable; New goal / habit / journal entry, Weekly review, Monthly review. Settings → Journal: prompts, private by default, blur previews.

**Fixed in review:** back-filled habit days before the habit's creation didn't count; private entries still appeared in Home "Recently edited" and in sidebar Recent; the habit settings form wrapped button groups in `<label>`, giving every weekday button the accessible name "Days"; review pages showed a "Pages" breadcrumb.

**Verified:** 102 unit tests, 37 e2e tests, 6 Rust tests (schema v6); reload of a 60k-record workspace 282 ms; screenshots of goals, goal, life roadmap, habits, habit, routine editor and runner, journal, weekly review and both Home presets in light and dark.

**Limitations:** private entries are hidden, not encrypted. Habit reminders fire only while Base is running. Goals can't depend on other goals.

## 2026-11-26 — Phase 3 completed

**New:** Planner (`g w`): Day (plan with estimates, capacity bar = estimates vs free working time after meetings, suggestions, single-day timeline to time-block, Focus 25 min, Shut down day → moves unfinished tasks and writes a summary + reflection into today's note), Week (8 columns: unscheduled + Mon–Sun with per-day capacity; drag to plan), Year (12-month heatmap, milestones ringed). Settings → Planning: working hours/days, keep running in background (desktop).
Tasks: start date, dependencies (blocked by/blocking, cycles refused, "Blocked" chip), Matrix view (drag between quadrants re-prioritises), multi-select (⌘/Ctrl-click, Shift-click, Shift+J/K) with a bulk bar (complete, priority, schedule, project, delete).
Calendar: recurring events ask "This event / This and following / All events" for edits, drags, resizes and deletes; series support `until`/`count`/excluded dates; Calendars panel: show/hide, subscribe to ICS feeds (refresh every 30 min), import/export `.ics` (time zones via TZID, RRULE, EXDATE, overrides).
Projects: areas (create, rename inline, delete, group by area), Roadmap view, "All workspaces" portfolio, recent completions + history on the overview.
Home: drag to reorder widgets, Focus widget (25/50/90 min). Focus sessions count down in the tab bar, notify and log time.
Desktop: tray icon (Open, Quick capture, Quit); closing the window hides to the tray so reminders and timers keep running.

**Fixed in review:** menus opened inside dialogs rendered *under* the dialog (z-index), so the Repeat picker in the event dialog couldn't be used; the calendar side panel forgot its tab when switching views; the portfolio read storage before pending writes landed.

**Verified:** 83 unit tests, 31 e2e tests, 6 Rust tests; screenshots of Planner day/week/year, Matrix, Roadmap, scope dialog, Calendars panel in light and dark; desktop launched, migrated to schema v5, tray initialised.

**Limitations:** ICS subscriptions are read-only; in the browser build only feeds that allow cross-origin requests load (desktop loads any). Ordinal/complex repeat rules (e.g. "2nd Monday") import approximately, with a warning.

## 2026-11-26 — Phase 2.5 and Phase 3

**Knowledge (2.5):** daily notes (`g d`, previous/next day, date picker), page aliases (match in `[[`, palette and unlinked mentions), global graph (`g g`) and local graph in the inspector, Pages filters (All / Daily notes / Templates / Orphans), templates (4 built-in + "Use as template", insert from `/` or the palette), version history (snapshot every 10 min of editing; restore saves the current state first), synced blocks (`/synced`, edit anywhere, "Unsync"), columns (`/2 columns`, `/3 columns`), maths (`/equation`, `/inline formula`, live KaTeX preview), YouTube (`/video` or paste a link; nothing loads from YouTube until you press play), bookmarks (`/bookmark` or paste a link on an empty line; title/description/site/thumbnail fetched and stored locally; title and description stay editable; "Turn into link").

**Productivity (3):** projects (`g o`), milestones, progress rings in the sidebar, project tasks grouped by milestone with full keyboard support, documents tab, timeline; subtasks; recurring tasks (daily, weekdays, weekly, fortnightly, monthly, quarterly, yearly; from due date or completion); reminders (OS notification + toast; missed ones up to 12 h fire on launch); calendar (`g c`; day/week/month; drag to create, drag to move, resize; recurring and all-day events; tasks due shown; drag a task from the side panel to time-block it; `t`, `j/k`, `d/w/m`); timers (start from any task, badge in the tab bar, totals per task and project); Home with widgets (Today, Agenda, Inbox, Today's note, Upcoming deadlines, Active projects, Time tracked, This week, Pinned, Recently edited), presets (Today, Personal, Business, Weekly review) and Customize mode.

**Platform:** storage v3/v4 on IndexedDB and SQLite (projects, milestones, events, time entries, synced blocks, page versions, workspace snapshot). Desktop: link fetching in Rust (http(s) only, size/time limits, images refused from private networks), native notifications, separate always-on-top capture window for `base --capture`.

**Verified:** 71 unit tests, 22 e2e tests, 6 Rust tests; screenshots of every new view in light and dark; desktop launched against the Phase 2 database, migrated to v4, opened the capture window (confirmed via `hyprctl clients`). Bugs found and fixed during review: KaTeX broken by a CSS class collision (`.vlist`), formatting menu shown over embeds in production builds, columns caret, project-list keyboard, stale-snapshot reload after bulk changes, a per-row O(n) subtask count.

**Limitations:** bookmarks in the *browser* build only get previews from sites that allow cross-origin requests (most don't); the desktop app fetches any site. Synced block text isn't in full-text search yet. Reminders only fire while Base is running. Recurring events are edited as a whole series. On Hyprland, the capture window tiles unless you add a float rule (README).

## 2026-11-26 — Phase 2: documents and knowledge

**Works now:**

- **Block editor** (TipTap 3): headings, bulleted/numbered lists, checklists, toggles, callouts, quotes, code blocks, tables, dividers, images. Markdown shortcuts (`#`, `-`, `1.`, `[]`, `>`, ```` ``` ````, `---`). `/` menu with fuzzy filtering. Bubble menu for bold/italic/strike/code/link. Hover gutter: `+` adds a block, grip drags it. Autosave 400 ms + flush on blur/hide/unload/unmount. Phase 1 plain-text pages convert on open.
- **Links:** `[[` or `@` opens a page picker (or creates the page). Links show the target's live title, open on click (⌘/Ctrl-click → new tab), and show as struck-through if the target is deleted.
- **Inspector for pages:** outline (click to scroll), backlinks, unlinked mentions, history.
- **Tags:** add under the page title, sidebar Tags section, tag view, palette search for tags.
- **Search:** palette searches page *content* offline via a Web Worker index, with snippets.
- **Trash:** delete moves a page and its subpages to Trash; restore brings the subtree back (lifting to top level if the parent is still deleted); permanent delete with confirmation; Empty trash.
- **Backups:** automatic daily snapshot of all workspaces (last 10 kept), Back up now, restore or import a file as *new* workspaces with remapped ids (never overwrites). Desktop stores backup files in `<app data>/backups/`.
- **History:** creation and edits logged per task/page (typing coalesced to one entry per 10 min).
- **Desktop:** SQLite schema v2 (relations, tags, attachments, activity, backup index); `base --capture` opens capture in the running app; global shortcut registered where the OS allows.
- **Resilience:** a crashing view shows an inline error with "Try again" instead of blanking the app.

**Verified:** typecheck clean; 42 unit tests; 15 Playwright e2e tests (blocks persist across reload, backlinks, trash restore/purge, full-text search, tags, backup→restore); 4 Rust tests; desktop launched against the Phase 1 database and migrated v1→v2, wrote its first automatic backup, and a second `base --capture` handed off and exited in 144 ms. Editor screenshots inspected in light and dark.

**Not verified / limitations:**

- The capture dialog opening from `base --capture` on desktop was not visually confirmed (no screen access); the event path is the same one the web build uses.
- The global shortcut registers without error on Linux, but Wayland compositors generally don't deliver app-registered global keys. On Hyprland bind it yourself: `bind = SUPER SHIFT, SPACE, exec, base --capture`.
- Export/backup JSON excludes image bytes (attachments are content-addressed in local storage). Restores on the same device keep images; moving to another device loses them until attachment export lands.
- No table row/column controls beyond keyboard (Tab adds a row at the end).
- Page typing isn't in the app-level undo stack (editor-native undo handles it).
- Editor chunk is 168 KB gzip, loaded on first page open.

## 2026-11-26 — Phase 0 + Phase 1 foundation

**Works now (web and desktop builds):**

- Shell: resizable/collapsible sidebar with hover-peek, workspace switcher, nested page tree, pinned, modules (hideable), recent, reorderable sections; tab strip with per-tab history, middle-click close, context menu; split view (two panes, focus indicator); resizable inspector; breadcrumbs; focus mode.
- Command palette (⌘K) and Go-to (⌘P): fuzzy search across navigation, commands, pages and open tasks; grouped; highlighted matches; ⌘↵ opens in a new tab.
- Quick capture (Q) into the Inbox; inbox processing into task/page/archive by key or button.
- Tasks: Today / Upcoming / Anytime / Someday / Logbook; inline composer; virtualised list; j/k, x, 1–4/0, t, s, Enter (rename), ⌫ (delete with undo); context menu; inspector details (status, priority, due, someday, notes).
- Pages: create, nest, pin, rename, write (plain text, autosave 350 ms + flush on blur/hide/unload), delete with undo/restore; all-pages list.
- Settings: theme (system/light/dark), accent presets + custom, density, text size, motion; workspaces; sidebar modules; shortcut list; data (engine, counts, JSON export, large-workspace generator).
- Undo/redo (⌘Z / ⌘⇧Z) for all structured edits, with toasts.
- Storage: IndexedDB (web), SQLite via Tauri commands (desktop).

**Verified:** typecheck clean; 23 unit tests; 9 Playwright e2e tests (incl. 50k-task perf run); 3 Rust tests; screenshots of key screens in light and dark inspected.

**Not done / limitations:**

- Page body is plain text — the block editor is Phase 2.
- Home widgets are fixed (Today, Inbox, Pinned, Recent); customisation is Phase 3.
- No global OS capture shortcut yet; no automatic backups yet (JSON export only).
- Large-workspace cold load (60k records) is 2.4 s on web — over target; plan in PERFORMANCE.md.
- Reference apps were not inspected live (UI_REFERENCES.md).
- Modules other than Home/Inbox/Tasks/Pages/Settings are placeholders.
- Tauri desktop not yet tested on macOS.

## Security hardening (branch `security/pqc-hardening`)

- Desktop TLS: hybrid X25519MLKEM768 key exchange via rustls + aws-lc-rs (D-054). Rust tests: 10 pass, plus 1 ignored live-handshake test that passes when run.
- SSRF: public addresses can't redirect or rebind to private ones; fetch_text now covered (D-055).
- Owner-only data directory and backups on Unix; `openExternal` for all external links; CSP meta for the web build (D-057).
- Dependencies: rusqlite 0.41 (RUSTSEC-2026-0459 in bundled SQLite); `npm audit` and `cargo audit` have no vulnerabilities (remaining cargo warnings are unmaintained/unsound transitive crates from Tauri/GTK).
- Inventory, provider-controlled items and recommendations: `docs/SECURITY.md`.

## Account sync pilot

Settings → Account & sync supports passwordless sign-in, opt-in workspace sync and downloads, attachments, pausing and conflict resolution. See [setup and pilot limits](SYNC.md).

## Phase 7 · Connectivity

Base 0.7 includes workspace archive round trips, Notion and Obsidian migrations, legacy import reports, optional account sync, Google/CalDAV event editing, scoped MCP access, an AI draft workflow, and optional FX lookups. [Setup and limits](CONNECTIVITY.md).

## Base Memory

The desktop Library previews chat, mailbox, message, notes, social-archive and calendar imports. It can also read Google Calendar and CalDAV calendars already connected in Base and archive new or edited events on demand. It stores records and attachments outside workspace sync, supports offline full-text and optional local Ollama search, and exposes cited excerpts through collection-scoped MCP grants. [Setup and supported formats](MEMORY.md).
