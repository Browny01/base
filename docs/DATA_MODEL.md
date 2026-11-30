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

## Implemented (Phases 1–2)

```ts
Workspace { id, name, color, sortKey, createdAt, updatedAt, archivedAt }
Task      { …common, title, notes, status, priority, dueDate, startDate, someday, parentId, completedAt, sortKey }
Page      { …common, title, doc /* ProseMirror JSON */, content /* plain-text projection */, parentId, pinned, sortKey }
Capture   { …common, text, kind: note|task|idea|link, processedAt }
Relation  { …common, kind: link|tag, fromType, fromId, toType, toId }
Tag       { …common, name, color }
Activity  { id, workspaceId, entityType, entityId, label, at }          // append-only, queried per entity
Attachment{ id = sha256, mime, bytes }                                  // content-addressed, global
BackupMeta{ id, createdAt, reason, workspaces, records, bytes }          // + JSON payload
```

Phase 2.5/3 additions:

```ts
Page      += dailyDate?, aliases?, isTemplate?, projectId?
Task      += projectId?, milestoneId?, recurrence?, remindAt?, estimateMin?
Project   { …common, name, status, priority, color, startDate, targetDate, briefPageId, sortKey }
Milestone { …common, projectId, name, targetDate, completedAt, sortKey }
CalendarEvent { …common, title, notes, allDay, start, end, date, endDate, tz, recurrence, taskId, color }
TimeEntry { …common, start, end|null, note, taskId, projectId }
SyncedBlock { …common, doc, content }
PageVersion { id, workspaceId, pageId, at, title, doc }        // not loaded into memory
Recurrence { freq: daily|weekly|monthly|yearly, interval, byWeekday?, from: due|completion }
Workspace += home?: { preset, widgets: [{ id, type, span }] }
```

Phase 3 completion (schema v5):

```ts
Area      { …common, name, color, parentId, sortKey }
ExternalCalendar { …common, name, color, url, visible, lastSyncedAt, lastError }   // ICS subscription
Project   += areaId?
CalendarEvent += calendarId?, externalUid?, exdates?, seriesId?, originalDate?
Recurrence += until?, count?
TimeEntry += plannedMin?          // focus session length
Relation.kind += "blocks"         // from blocks to
```

Phase 4 (schema v6):

```ts
Goal      { …common, name, level: vision|long|year|quarter|month, status: active|planned|opportunity|achieved|paused|dropped,
            parentId, category, color, metric: { unit, baseline, target, current } | null, keyResults: KeyResult[],
            startDate, targetDate, motivation, pathways, notes, checkIns: { at, value|null, note }[], archivedAt, sortKey }
Habit     { …common, name, notes, kind: boolean|count|duration, target, unit,
            schedule: { type: daily } | { type: weekdays, days } | { type: weekly, times },
            restDays, category, color, goalId, reminderTime "HH:MM"|null, pausedAt, archivedAt, sortKey }
HabitLog  { …common, habitId, date, value, note }                  // one per habit per day
Routine   { …common, name, notes, timeOfDay, steps: { id, title, minutes, habitId }[], completions: LocalDate[], color, sortKey }
Page      += journalKind?, journalDate?, mood? (1–5), energy? (1–5), private?
Project   += goalId?
TimeEntry += habitId?, goalId?      // duration-habit timers add minutes to that day's log
```

New document nodes: `columns`/`column`, `inlineMath`/`blockMath { latex }`, `bookmark { url, title, description, siteName, image, favicon, status }`, `youtube { videoId, start, title, thumb, url }`, `syncedBlock { blockId }`.

Page documents: custom node `wikiLink { pageId, label }` (label is a snapshot for search/export; the UI shows the live title), `callout { tone }`, `image { src: "attachment:<sha256>" }`.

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
| Collection (database) ✓ | id, name, description, color, properties: PropertyDef[], views: ViewDef[], templates, layout {order, hidden} | 5 |
| PropertyDef (on collection) ✓ | id, name, type (21 types), options (select/status with group), currency/decimals/format, max, includeTime, relation {target, reversePropId, limit}, rollup {relationPropId, targetPropId, fn}, formula | 5 |
| DbRecord ✓ | id, collectionId, values JSON (by property id; relation = id[], currency = minor units, date = `YYYY-MM-DD[THH:mm]`, range = {start,end}), pageId (body, lazy), sortKey | 5 |
| ViewDef (on collection) ✓ | id, name, type (table/board/list/gallery/calendar/timeline/chart/tree), filters + mode, sorts, groupBy, visible, widths, aggregates, formats, date/end/cover/parent props, chart | 5 |
| Person ✓ (`people`) | kind (person/organisation), name, orgId, role, email, phone, website, location, categories[], notes, birthday, followUpDate, followUpNote, starred, archivedAt | 6 |
| Interaction ✓ | personIds[], kind (meeting/call/email/message/note), date, summary, pageId (meeting notes), projectId | 6 |
| Opportunity ✓ | name, stage (lead → won/lost), personId, orgId, value (minor units) + currency, expectedClose, projectId (when it became a project) | 6 |
| Skill ✓ | name, kind (skill/interest/topic), level 0–5, targetLevel, priority 1–3, goalId, projectIds[], roadmap [{id, title, done, taskId}], history [{at, level, note}], questions, notes, pageId | 6 |
| LearningItem ✓ | title, kind (book/course/article/video/podcast/paper/other), status, author, url, skillIds[], progress/total, rating, notes, pageId, startedAt/finishedAt | 6 |
| Account ✓ | name, type, currency, opening (minor units), valuations [{date, value}], business | 6 |
| Transaction ✓ | date, amount (**signed integer minor units**), currency, accountId, category, payee, notes, business, projectId, personId, recurringId, transferId, importKey | 6 |
| Budget ✓ / RecurringItem ✓ / SavingsGoal ✓ | category + monthly amount · name, kind, amount, recurrence, nextDate, active · name, target, accountId or saved, targetDate, goalId | 6 |
| Resource ✓ | kind (file/link/snippet/note), title, url, attachmentId (SHA-256), fileName, mime, size, content, language, description, tags[], collection, starred | 6 |
| Task / TimeEntry additions ✓ | task.assigneeId (person), task.skillId (practice); timeEntry.skillId, learningId (study sessions) | 6 |
| Workspace additions ✓ | finance {baseCurrency, rates (decimal strings)}, insights {priorities by `dim:id`, hidden cards} | 6 |

### Relationship engine (implemented for links and tags)

```
relations { id, workspaceId, fromType, fromId, toType, toId, kind, props JSON, createdAt, deletedAt }
  index (fromType, fromId), (toType, toId), (kind)
```

`kind` examples: `link` (wiki-link/mention), `tag`, `parent`, `belongs_to` (task→project), `supports` (habit→goal), `contributes` (milestone→goal), `about` (note→person). Backlinks are a reverse index query, not stored twice. Rollups (project progress from tasks) are computed from relations, cached in memory and invalidated by table versions.

### Activity history (implemented)

Append-only `activity`, written by `commit()`: one row per changed task/page per undoable batch; silent edits (typing) coalesced to one row per entity per 10 minutes. Diffs are not stored yet (needed for version history, Phase 2.5).

### Schema versions

v8 adds people, interactions, opportunities, skills, learningItems, accounts, transactions, budgets, recurring, savingsGoals and resources; v7 adds collections and dbRecords; v6 adds goals, habits, habitLogs and routines; v5 adds areas and calendars. v3 adds projects, milestones, events, timeEntries, syncedBlocks and page versions; v4 adds the workspace snapshot cache. IndexedDB v2 and SQLite `user_version` 2 add relations, tags, attachments, activity and the backup index. Both migrate forward in place; v1 data is untouched.
