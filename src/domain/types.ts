/**
 * Core domain types. Phase 1 persists workspaces, tasks, pages and captures.
 * The full entity model (projects, goals, habits, relationships, …) is specified
 * in docs/DATA_MODEL.md and lands in later phases.
 */
export type Id = string;
/** Epoch milliseconds. */
export type Timestamp = number;
/** Local calendar date, `YYYY-MM-DD`. Dates without times never carry a zone. */
export type LocalDate = string;

export interface HomeWidget {
  id: string;
  type: string;
  /** 1 = half width, 2 = full width. */
  span: 1 | 2;
}

export interface Workspace {
  id: Id;
  name: string;
  /** Per-workspace Home layout. */
  home?: { preset: string; widgets: HomeWidget[] };
  /** Hex colour used for the workspace mark. */
  color: string;
  sortKey: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  archivedAt: Timestamp | null;
}

/** Fields shared by every workspace-scoped entity. */
export interface EntityBase {
  id: Id;
  workspaceId: Id;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** Soft-deleted entities are hidden but restorable. */
  deletedAt: Timestamp | null;
}

export type TaskStatus = "todo" | "in_progress" | "waiting" | "done" | "cancelled";
/** 0 none, 1 urgent, 2 high, 3 medium, 4 low (Linear ordering). */
export type Priority = 0 | 1 | 2 | 3 | 4;

export interface Task extends EntityBase {
  title: string;
  notes: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: LocalDate | null;
  startDate: LocalDate | null;
  someday: boolean;
  parentId: Id | null;
  completedAt: Timestamp | null;
  sortKey: number;
  // Phase 3 (optional: older records don't have them)
  projectId?: Id | null;
  milestoneId?: Id | null;
  recurrence?: Recurrence | null;
  /** Epoch ms. Fires while Base is running. */
  remindAt?: Timestamp | null;
  estimateMin?: number | null;
}

/** Date-based recurrence. Dates repeat on the calendar, so DST never shifts them. */
export interface Recurrence {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  /** Weekly only: 0 = Sunday … 6 = Saturday. */
  byWeekday?: number[];
  /** Next occurrence counts from the due date (fixed schedule) or from completion. */
  from: "due" | "completion";
  /** Last date (inclusive) the series may occur on. */
  until?: LocalDate | null;
  /** Maximum number of occurrences (imported calendars). */
  count?: number | null;
}

export interface Page extends EntityBase {
  title: string;
  /** Block document (TipTap/ProseMirror JSON). Null for pages created before Phase 2. */
  doc: DocNode | null;
  /** Plain-text projection of `doc`, kept for search, previews and word counts. */
  content: string;
  parentId: Id | null;
  pinned: boolean;
  sortKey: number;
  // Phase 2.5 / 3 (optional: older records don't have them)
  /** Set for daily notes: one page per local date. */
  dailyDate?: LocalDate | null;
  aliases?: string[];
  isTemplate?: boolean;
  projectId?: Id | null;
  icon?: string | null;
}

export type CaptureKind = "note" | "task" | "idea" | "link";

export interface Capture extends EntityBase {
  text: string;
  kind: CaptureKind;
  processedAt: Timestamp | null;
}

/** Minimal ProseMirror JSON shape; the domain layer doesn't depend on the editor. */
export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

export type EntityType = "task" | "page" | "capture" | "tag" | "project" | "event";
/** link: wiki-link/mention · tag: entity tagged with a tag. */
/** link: wiki-link · tag: tagged with · blocks: task `from` blocks task `to`. */
export type RelationKind = "link" | "tag" | "blocks";

/** Generic edge between any two entities. Backlinks are reverse lookups. */
export interface Relation extends EntityBase {
  kind: RelationKind;
  fromType: EntityType;
  fromId: Id;
  toType: EntityType;
  toId: Id;
}

export interface Tag extends EntityBase {
  name: string;
  color: string;
}

export type ProjectStatus = "planned" | "active" | "paused" | "completed" | "cancelled";

export interface Project extends EntityBase {
  name: string;
  status: ProjectStatus;
  priority: Priority;
  color: string;
  startDate: LocalDate | null;
  targetDate: LocalDate | null;
  /** The project's brief is a page owned by the project. */
  briefPageId: Id | null;
  sortKey: number;
  areaId?: Id | null;
}

export interface Milestone extends EntityBase {
  projectId: Id;
  name: string;
  targetDate: LocalDate | null;
  completedAt: Timestamp | null;
  sortKey: number;
}

export interface CalendarEvent extends EntityBase {
  title: string;
  notes: string;
  allDay: boolean;
  /** Timed events: epoch ms. All-day events: start/end of the first day (local), plus `date`/`endDate`. */
  start: Timestamp;
  end: Timestamp;
  date: LocalDate | null;
  endDate: LocalDate | null;
  /** IANA zone the event was created in. */
  tz: string;
  recurrence: Recurrence | null;
  /** Time block for a task. */
  taskId: Id | null;
  color: string | null;
  // Phase 3 completion (optional on older records)
  /** Subscribed calendar this event came from; null = your own calendar. */
  calendarId?: Id | null;
  /** UID from an imported/subscribed calendar, for updates on refresh. */
  externalUid?: string | null;
  /** Dates removed from a recurring series. */
  exdates?: LocalDate[];
  /** Set on a single edited occurrence that was split off a series. */
  seriesId?: Id | null;
  originalDate?: LocalDate | null;
}

/** An overlay calendar: your own (no url) or a read-only ICS subscription. */
export interface ExternalCalendar extends EntityBase {
  name: string;
  color: string;
  url: string | null;
  visible: boolean;
  lastSyncedAt: Timestamp | null;
  lastError: string | null;
}

/** Workspace → Area → Project. Areas can nest. */
export interface Area extends EntityBase {
  name: string;
  color: string;
  parentId: Id | null;
  sortKey: number;
}

export interface TimeEntry extends EntityBase {
  start: Timestamp;
  /** Null while the timer is running. */
  end: Timestamp | null;
  note: string;
  taskId: Id | null;
  projectId: Id | null;
  /** Focus sessions: planned length in minutes; the timer counts down and stops itself. */
  plannedMin?: number | null;
}

/** A block whose content lives here and appears in several pages. */
export interface SyncedBlock extends EntityBase {
  doc: DocNode;
  content: string;
}

export interface TableMap {
  tasks: Task;
  pages: Page;
  captures: Capture;
  relations: Relation;
  tags: Tag;
  projects: Project;
  milestones: Milestone;
  events: CalendarEvent;
  timeEntries: TimeEntry;
  syncedBlocks: SyncedBlock;
  areas: Area;
  calendars: ExternalCalendar;
}
export type TableName = keyof TableMap;
export const TABLES: TableName[] = ["tasks", "pages", "captures", "relations", "tags", "projects", "milestones", "events", "timeEntries", "syncedBlocks", "areas", "calendars"];

/** Snapshot of a page, stored outside the live tables. */
export interface PageVersion {
  id: Id;
  workspaceId: Id;
  pageId: Id;
  at: Timestamp;
  title: string;
  doc: DocNode | null;
}

/** Append-only history entry. Stored, never loaded wholesale into memory. */
export interface Activity {
  id: Id;
  workspaceId: Id;
  entityType: EntityType;
  entityId: Id;
  label: string;
  at: Timestamp;
}

export interface BackupMeta {
  id: Id;
  createdAt: Timestamp;
  reason: "auto" | "manual" | "pre-restore";
  workspaces: number;
  records: number;
  bytes: number;
}

export const PRIORITY_LABEL: Record<Priority, string> = {
  0: "No priority",
  1: "Urgent",
  2: "High",
  3: "Medium",
  4: "Low",
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "Todo",
  in_progress: "In progress",
  waiting: "Waiting",
  done: "Done",
  cancelled: "Cancelled",
};

export const isTaskOpen = (t: Task) => t.status !== "done" && t.status !== "cancelled";

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planned: "Planned",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  cancelled: "Cancelled",
};
