# Design system

Source of truth: `src/design/tokens.css`. Components consume tokens only; never hard-code a colour, size, radius or duration.

## Character

Linear's shell (compact, neutral, precise), Craft's documents (generous type, calm column), Notion's structure (nesting, flexible views). Calm, dense, intentional. No cards-for-everything, no gradients, no glass.

## Surfaces

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg-app` / `--bg-sidebar` | `#f7f7f8` | `#0c0c0e` | Window chrome, sidebar |
| `--bg-content` | `#ffffff` | `#121214` | The inset content panel |
| `--bg-elevated` / `--bg-overlay` | white | `#18181b` / `#1b1b1f` | Menus, dialogs, palette |
| `--bg-subtle` / `--bg-muted` | | | Inputs at rest, segmented tracks |
| `--bg-hover` / `--bg-active` | 4.5% / 7.5% ink | 4.5% / 7.5% white | Interaction states (alpha so they work on any surface) |
| `--bg-selected` | accent 10% | accent 16% | Selected rows |

Dark mode is tuned separately: darker chrome than content (inverse of light), lower-contrast borders, stronger shadows with a 1px light edge instead of drop shadow alone.

The content area is an **inset panel** (8px gutter, `--radius-lg`, 1px border) floating on the app background — this separates navigation from work without heavy dividers.

## Text

| Token | Use |
|---|---|
| `--fg` | Primary text |
| `--fg-secondary` | Nav items, secondary labels |
| `--fg-muted` | Metadata, section headers, icons |
| `--fg-faint` | Placeholders, counts, separators |

## Accent

One user-selectable accent (`--accent`, default `#5e7cf0`). Hover, subtle and text variants are derived with `color-mix(in oklab, …)`, so any custom colour produces a coherent set. Accent is reserved for: selection, focus, primary buttons, today/due chips, completed checkmarks. Semantic colours (`--success/warning/danger/info`) and priority colours are fixed.

## Typography

Inter Variable, bundled (offline). Features `cv01–cv11, ss03` for a cleaner UI cut. Base size **13px** (Linear-like density).

| Token | px | Use |
|---|---|---|
| `--text-2xs` | 10.5 | Kbd |
| `--text-xs` | 11.5 | Meta, section heads, chips |
| `--text-sm` | 12.5 | Nav, buttons, settings |
| `--text-base` | 13 | Rows, body UI |
| `--text-md`/`lg` | 14/15 | Palette input, inspector title |
| `--text-xl`/`2xl` | 18/22 | Settings and Home headings |
| `--text-doc-title` / `--text-doc-body` | 30 / 15.5 | Documents (Craft influence) |

Weights 420/510/590/680 (variable font). Headlines use negative tracking. Text size setting scales every token via `--text-scale` (0.93–1.22).

## Spacing, density, radii

4px grid (`--space-*`). Row heights scale by `--density` (0.88 compact, 1 default, 1.14 comfortable): `--row-height` 30px, `--control-height` 28px. Radii are small: 3/5/6/8/12px; only dialogs use 12px.

## Shadows and z-index

Shadows are used only for things that float (menus, dialogs, toasts, sidebar peek). Z-layers: sticky 10 · sidebar peek 40 · dropdown 100 · popover 110 · dialog 200 · palette 210 · toast 300 · tooltip 400.

## Components (Phase 1)

`src/design/ui/index.tsx`: Button (ghost/secondary/primary/danger, sm/md), IconButton (with tooltip + shortcut), Kbd/ShortcutHint, Tooltip, DropdownMenu + ContextMenu (one item model, submenus, checks, hints, danger), Dialog, TaskCheck, PriorityIcon, Segmented, Switch, EmptyState, Toaster. Shell-level: nav items, sections, tabs, pane header with breadcrumbs, inspector property rows, palette.

## Rules

- Hierarchy from type, spacing and alignment — not boxes. Group with a hairline (`--border-subtle`) or a section header.
- Icons 15–16px, 1.75 stroke, muted by default; only where they aid scanning.
- Every interactive element has hover, active (press), focus-visible and disabled states.
- Free-text fields show no focus ring (the caret is the indicator); controls do.
- Empty states: one icon, one sentence of purpose, one action. Unbuilt modules say they're unbuilt.
- Accessibility: WCAG 2.2 AA contrast for `--fg`, `--fg-secondary`, `--fg-muted` on both content surfaces. `--fg-faint` is decorative/placeholder only.
