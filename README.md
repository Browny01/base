<p align="center"><img src="public/base-icon.png" alt="Base" width="96" /></p>

# Base

A local-first personal and business operating system: tasks, pages, inbox and — over the coming phases — projects, calendar, goals, habits, journal, databases, learning, finance and people, all in one interconnected app.

Runs as a desktop app (Tauri 2 + SQLite) or in the browser (IndexedDB). No account, no network requests.

**Status:** Phases 2.5 (knowledge extras) and 3 (projects, calendar, time) complete. See [docs/PROGRESS.md](docs/PROGRESS.md).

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

`⌘K` palette · `⌘P` go to · `Q` capture · `C` new · `G` then `H/I/T/U/P/D/C/O/G/W/L/B/J/A` navigate (home, inbox, today, upcoming, pages, daily note, calendar, projects, graph, planner, goals, habits, journal, databases) · `⌘\` sidebar · `⌘.` inspector · `⌘⇧\` split · `?` all shortcuts. (Ctrl instead of ⌘ on Linux/Windows.)

## Docs

[Product](docs/PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Design system](docs/DESIGN_SYSTEM.md) · [UI references](docs/UI_REFERENCES.md) · [Motion](docs/MOTION.md) · [Performance](docs/PERFORMANCE.md) · [Roadmap](docs/ROADMAP.md) · [Decisions](docs/DECISIONS.md) · [Security](docs/SECURITY.md) · [Testing](docs/TESTING.md)
