# Product

The full, authoritative product specification is in [SPEC.md](SPEC.md) (kept verbatim). This page summarises it and records where the rebuild started.

## Mission

Base is the single application for managing a whole life — businesses, projects, knowledge, goals, habits, learning, finances — as one interconnected, local-first operating system rather than a bundle of separate apps.

Three equal pillars: **design and UX**, **speed**, **flexibility and interconnectedness**.

## Principles

- **Local-first.** Fully useful with no account, no network and no subscription. Cloud sync is a later, optional capability.
- **Create once, reference everywhere.** One record, many views. No feature-specific copies.
- **Keyboard-first, mouse-friendly.** Every frequent action has a shortcut; every shortcut is discoverable.
- **Honest UI.** Unbuilt modules say so. No fake data, no mock-ups presented as features.
- **AI optional.** Off by default; never silently changes data.

## Starting point: assessment of the previous implementation

Inspected `~/base` (≈96k lines, 249 TS/TSX files) on 2026-11-26.

| Area | Finding | Decision |
|---|---|---|
| Stack | Next.js 16 web app, a separate Vite+Tauri desktop app, a Vite web client, Cloudflare Workers/D1/R2 cloud, SwiftUI iOS/macOS clients, a Rust workspace service | Too many parallel surfaces for one person to keep consistent. Rebuild as one Vite/React codebase + Tauri. |
| Modules | Dashboard, tasks, calendar, projects + vision boards, notes, habits, finance, focus, news/markets, shopping/reading/watch lists | Concepts carried into the roadmap; code not reused. News/markets and shopping lists are not in the new spec and are dropped unless requested. |
| Data | SQLite on desktop, IndexedDB in browser, D1 in cloud, durable offline write queue | Same storage split kept (it was the right call); schema redesigned around a shared entity model. |
| Design | Mixed styles between surfaces | Replaced by a single token-based design system. |
| Branding | `public/base-icon-rounded.png`, Tauri icon set | **Reused** (`public/base-icon.png`, `src-tauri/icons/`). |
| Cloud/billing | Clerk + Stripe sandbox on Cloudflare | Not carried over. Cloud is Phase 7 and needs explicit approval for any paid infrastructure. |

**Preservation:** the old repository is untouched at `~/base`, with a backup branch `backup/pre-rebuild-2026-11-26` pointing at its `main`. The rebuild uses a new desktop identifier (`app.base.os`) so it never reads or writes the old app's data directory. No user data was migrated or deleted; a Base-legacy importer is a Phase 7 item.

## Modules and phases

See [ROADMAP.md](ROADMAP.md). Phase 1 (application foundation) is implemented; everything else is planned.
