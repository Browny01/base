# UI references

**Limitation:** Linear, Craft and Notion were **not inspected live** during Phase 0 — no browser access to their authenticated apps and no reference screenshots were provided. This breakdown is from working knowledge of their public applications. Before Phase 2 sign-off, add screenshots to `docs/references/` and re-check these decisions against them.

## Linear — 65% (visual language, shell)

| Pattern | Adopted in Base |
|---|---|
| Sidebar on app background, content in an inset bordered panel | ✓ `.panel` with 8px gutter |
| Workspace switcher at sidebar top with search + compose icons | ✓ |
| 13px base type, medium-weight nav, muted section headers that reveal controls on hover | ✓ |
| Collapsible sidebar sections; right-click to reorder | ✓ (context menu move up/down) |
| Breadcrumb header with contextual actions right-aligned | ✓ `PaneHeader` |
| View tabs under header (All / Active / Backlog) | ✓ Today / Upcoming / … |
| Dense list rows: status circle, priority bars, title, right-aligned meta chips | ✓ `TaskRow` |
| Priority icon: 3 bars; urgent as filled square with "!" | ✓ (own drawing) |
| ⌘K palette: grouped results, shortcut hints, footer key legend | ✓ |
| Keyboard sequences (`G` then `I`), single-key actions on selection (`X`, `1–4`) | ✓ |
| `?` shortcut reference | ✓ |
| Peek sidebar on left-edge hover when collapsed | ✓ |
| Right-side details panel | ✓ Inspector |
| Subtle 150ms menu/dialog scale+fade | ✓ MOTION.md |
| Not copied: brand colour (Base uses a cooler blue default), logo, iconography, exact spacing values | — |

## Craft — 20% (documents, personal content)

| Pattern | Adopted |
|---|---|
| Centred reading column (~720px), large bold title, quiet meta line under it | ✓ `PageView` |
| Generous body line height (1.65) and 15–16px body | ✓ |
| Click anywhere in the column to keep writing | ✓ |
| Card grids for documents | ✗ deliberately not — conflicts with Linear density; Home uses lists |
| Block-level styling, cards, page covers | Phase 2 (block editor), kept restrained |

## Notion — 15% (structure, flexibility)

| Pattern | Adopted |
|---|---|
| Nested pages in the sidebar with disclosure triangles and hover "+" | ✓ |
| Pin/favourite pages to a sidebar section | ✓ Pinned |
| Slash commands, block drag, databases with views/properties/relations | Phase 2 / 5 |
| Notion's loading states and page-load latency | ✗ — all local, no spinners for local data |

## Selective references

- **Things 3**: Today / Upcoming / Anytime / Someday / Logbook views; completed tasks stay in place until you leave the view. ✓
- **Raycast**: palette footer legend, ⌘↵ alternate action (open in new tab). ✓
- **Arc/browsers**: tab strip with middle-click close, split view. ✓
- Others (Amie, Attio, Habitify, Heptabase, Day One, Copilot Money) apply from Phase 3 onward.
