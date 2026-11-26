# Data model

## Hierarchy

Account → **Workspace** → Area → Project / Collection → Item. Phase 1 implements Workspace and three item types. Everything else below is the target model.

## Common fields (every workspace entity)

| Field | Type | Notes |
|---|---|---|
| `id` | string | Time-sortable: 9 chars base36 ms + 12 random. Stable forever. |
| `workspaceId` | string | Hard boundary. Cross-workspace links go through `relations`. |
| `createdAt` / `updatedAt` | epoch ms | `updatedAt` drives sync conflict resolution later. |
| `deletedAt` | epoch ms \| null | Soft delete. Trash + permanent delete controls in Phase 2. |

Dates without a time (`dueDate`, `startDate`) are stored as local `YYYY-MM-DD` strings so they never shift across time zones or DST. Timed events (Phase 3) will store UTC instants plus an IANA zone.

## Implemented (Phase 1)

```ts
Workspace { id, name, color, sortKey, createdAt, updatedAt, archivedAt }
Task      { …common, title, notes, status, priority, dueDate, startDate, someday, parentId, completedAt, sortKey }
Page      { …common, title, content /* plain text; block doc in Phase 2 */, parentId, pinned, sortKey }
Capture   { …common, text, kind: note|task|idea|link, processedAt }
```

`status`: `todo | in_progress | waiting | done | cancelled`. `priority`: 0 none, 1 urgent, 2 high, 3 medium, 4 low (sort order 1→4, then none).

### Storage

- **SQLite (desktop):** one table per entity type: `id PK, workspace_id (indexed), updated_at, deleted_at, data JSON`. Hot fields will be promoted to real columns with indexes as queries need them (e.g. `tasks(workspace_id, status, due_date)` in Phase 3).
- **IndexedDB (web):** one object store per type, keyPath `id`, index `workspaceId`. Versioned migrations in `src/data/idb.ts`.

## Target entities

Specialised tables, shared conventions — not one generic table (spec §12).

| Entity | Key fields | Phase |
|---|---|---|
| Block | id, pageId, parentBlockId, type, props JSON, content, sortKey | 2 |
| Tag | id, name, color; tagging via `relations(kind='tag')` | 2 |
| Attachment | id, hash (content-addressed, dedup), name, mime, size, path | 2 |
| Area | id, name, parentId | 3 |
| Project | id, areaId, name, status, priority, startDate, targetDate, description(pageId) | 3 |
| Milestone | id, projectId, name, targetDate, completedAt | 3 |
| Event | id, title, start (UTC), end, tz, allDay, rrule, calendarId | 3 |
| TimeEntry | id, start, end, subject relation | 3 |
| Goal | id, parentGoalId, horizon (vision/long/year/quarter/month), kind (quant/qual), baseline, target, unit | 4 |
| Habit | id, schedule (rrule-like), kind (bool/count/duration), target, pausedAt | 4 |
| HabitLog | habitId, date, value | 4 |
| Routine | id, name, steps (ordered habit/task refs) | 4 |
| JournalEntry | id, date, kind (daily/weekly/…), pageId, mood, energy | 4 |
| Collection (database) | id, name, schema: Property[] | 5 |
| Property | id, collectionId, type (text…formula), config JSON | 5 |
| Record | id, collectionId, values JSON (by property id) | 5 |
| View | id, collectionId, type (table/board/…), filters, sorts, groupBy, layout | 5 |
| Skill / Interest / Resource | … | 6 |
| Person / Organisation | … | 6 |
| Account / Transaction | amount as **integer minor units + currency code** (exact decimal) | 6 |

### Relationship engine (Phase 2)

```
relations { id, workspaceId, fromType, fromId, toType, toId, kind, props JSON, createdAt, deletedAt }
  index (fromType, fromId), (toType, toId), (kind)
```

`kind` examples: `link` (wiki-link/mention), `tag`, `parent`, `belongs_to` (task→project), `supports` (habit→goal), `contributes` (milestone→goal), `about` (note→person). Backlinks are a reverse index query, not stored twice. Rollups (project progress from tasks) are computed from relations, cached in memory and invalidated by table versions.

### Activity history (Phase 2)

Append-only `activity { id, entityType, entityId, action, diff JSON, at }`, written by `commit()` for undoable batches. Powers the inspector's history tab and weekly reviews.
