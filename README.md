<p align="center"><img src="public/base-icon.png" alt="Base" width="96" /></p>

# Base

A local-first personal and business operating system. Tasks, documents, projects, calendar, goals, habits, journal, custom databases, people, learning, finance, resources and insights — in one app where everything links to everything else.

Runs as a desktop app (Tauri 2 + Rust + SQLite) or in the browser (IndexedDB). Use Base offline or sign in to sync selected workspaces across devices. No telemetry. See [account sync setup](docs/SYNC.md) for hosted builds.

**Status:** Base 0.7 adds connectivity. Phase 8 covers refinement and distribution. See the [connectivity guide](docs/CONNECTIVITY.md) for setup and release limits, and the [roadmap](docs/ROADMAP.md) for upcoming work.

<p align="center"><img src="docs/screenshots/finance.png" alt="Finance overview" width="860" /></p>

## What's in it

| Area | Highlights |
|---|---|
| **Home & inbox** | Configurable widget dashboard, quick capture from anywhere (`Q`, or a global shortcut on desktop), inbox processing |
| **Tasks** | Today / Upcoming / Anytime / Someday / Logbook / Eisenhower matrix, recurrence, reminders, dependencies, estimates, bulk edit — all by keyboard |
| **Pages** | Block editor (TipTap), `[[links]]` and backlinks, tags, templates, synced blocks, embeds, maths, version history, graph view, daily notes |
| **Projects & time** | Milestones, roadmap, areas, portfolio across workspaces, calendar with time blocking and ICS subscriptions, planner with capacity, timers and focus sessions |
| **Personal OS** | Goal hierarchy with key results and roll-up progress, life roadmap, habits with streaks and heatmaps, routines, journal with mood/energy, weekly to yearly reviews |
| **Databases** | 21 property types, two-way relations, rollups, a safe formula language, 8 views (table, board, list, gallery, calendar, timeline, chart, tree), CSV import/export, embeds |
| **People** | Contacts and organisations, meeting history with note pages, follow-ups, a deal pipeline that turns won deals into projects |
| **Learning** | Skills, interests and research topics with proficiency levels, roadmaps that generate practice tasks, study sessions, a library of books, courses and more |
| **Finance** | Accounts, transactions (exact integer money, multi-currency), transfers, budgets, subscriptions, savings goals, net worth history, bank CSV import without duplicates |
| **Connectivity** | Notion and Obsidian imports, portable ZIPs, two-way single-event calendar sync, scoped local Bridge/MCP, and optional AI drafts |
| **Memory** | Desktop library for chats, mail, notes, calendar events and social archives, with offline search, source citations and read-only MCP grants. [Formats and setup](docs/MEMORY.md) |
| **Resources** | Drag-and-drop files (stored once, even if added twice), links, code snippets, research notes, previews, tags and collections |
| **Insights** | Day to year reports on time, tasks, workload, goals, habits, learning, money and mood — and tracked time against the priorities you intended. No made-up productivity scores |

<p align="center">
  <img src="docs/screenshots/person.png" alt="Contact page" width="420" />
  <img src="docs/screenshots/learning.png" alt="Learning dashboard" width="420" />
</p>

## Run it

```bash
npm install
npm run dev            # web: http://127.0.0.1:1420
npm run desktop:dev    # desktop (needs Rust; on Linux also WebKitGTK 4.1)
```

## Test

```bash
npm run typecheck && npm test && npm run e2e
cargo test --manifest-path src-tauri/Cargo.toml
```

## Quick capture from anywhere (desktop)

`base --capture` opens the capture box in the running app. On macOS/X11 ⌘⇧Space / Super+Shift+Space is registered automatically. On Wayland (e.g. Hyprland) bind it yourself:

```
bind = SUPER SHIFT, SPACE, exec, base --capture
windowrulev2 = float, class:^(base)$, title:^(Quick capture)$
windowrulev2 = size 580 200, class:^(base)$, title:^(Quick capture)$
windowrulev2 = center, class:^(base)$, title:^(Quick capture)$
```

## Keyboard

`⌘K` palette · `⌘P` go to · `Q` capture · `C` new · `?` all shortcuts · `⌘\` sidebar · `⌘.` inspector · `⌘⇧\` split (Ctrl instead of ⌘ on Linux/Windows).

Go to: `G` then `H` home · `I` inbox · `T` today · `U` upcoming · `P` pages · `D` daily note · `C` calendar · `O` projects · `G` graph · `W` planner · `L` goals · `B` habits · `J` journal · `A` databases · `E` people · `S` learning · `F` finance · `R` resources · `N` insights.

## Privacy

Link previews, sync and connected integrations use the network when enabled or requested. Base relies on your OS and disk encryption for data at rest. The Memory library and its search index stay on the device. See [security and privacy](docs/SECURITY.md).

## Docs

[Product](docs/PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Design system](docs/DESIGN_SYSTEM.md) · [UI references](docs/UI_REFERENCES.md) · [Motion](docs/MOTION.md) · [Performance](docs/PERFORMANCE.md) · [Roadmap](docs/ROADMAP.md) · [Decisions](docs/DECISIONS.md) · [Security](docs/SECURITY.md) · [Testing](docs/TESTING.md)
