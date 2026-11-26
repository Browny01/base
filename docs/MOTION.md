# Motion

Animations explain change; they never delay it. All durations are tokens in `tokens.css` and collapse to 1ms under reduced motion (OS preference or Settings → Motion).

## Durations (implemented)

| Token | ms | Used by |
|---|---|---|
| `--dur-press` | 80 | Button/icon press scale (0.97 / 0.92) |
| `--dur-hover` | 100 | Hover backgrounds and colour |
| `--dur-check` | 140 | Checkbox fill, check stroke draw (delayed 35%), switch thumb |
| `--dur-tooltip` | 130 | Tooltip rise (after 500ms intent delay; 300ms skip window) |
| `--dur-menu` | 150 | Dropdown/context menu scale 0.97→1 + fade, section chevrons |
| `--dur-popover` | 160 | Composer reveal |
| `--dur-dialog` | 190 | Dialog/palette rise + scale 0.985, backdrop fade |
| `--dur-tab` | 150 | Tab and view-tab state, tab enter |
| `--dur-sidebar` | 210 | Sidebar collapse (width + transform), peek |
| `--dur-panel` | 220 | Inspector open/close, toast enter |
| `--dur-layout` | 200 | Section collapse (grid-rows 1fr↔0fr) |

Exit animations run at ~70% of the enter duration with `--ease-in`.

## Easing

`--ease-out` (0.16, 1, 0.3, 1) for things arriving; `--ease-in` for leaving; `--ease-standard` (0.2, 0, 0, 1) for state changes. No springs or overshoot except the checkbox pop (scale 0.8 → 1.12 → 1), the one intentional moment of satisfaction.

## Rules

- Animate `transform` and `opacity`. Width is animated only for the sidebar/inspector slot (one element; content inside has a fixed width so it doesn't reflow per frame).
- CSS transitions everywhere → interruptible by default: toggling the sidebar mid-animation reverses from the current position.
- Resizing disables transitions (`[data-resizing]`) so drags track the pointer 1:1.
- No page transitions between routes; views render instantly.
- No loading animations for local data. The boot state is a blank surface (sub-100ms in practice), not a spinner.
- Task completion: check draws, title fades to muted with strikethrough; the row stays in place until the view is left (Things behaviour) so the list never jumps under the cursor.

## Planned

Drag-and-drop reordering with layout animation (Motion for React, Phase 2), view-switch cross-fade for database views (Phase 5), progress bar easing for goals (Phase 4).
