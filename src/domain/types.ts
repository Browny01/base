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

export interface Workspace {
  id: Id;
  name: string;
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

export type EntityType = "task" | "page" | "capture" | "tag";
/** link: wiki-link/mention · tag: entity tagged with a tag. */
export type RelationKind = "link" | "tag";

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

export interface TableMap {
  tasks: Task;
  pages: Page;
  captures: Capture;
  relations: Relation;
  tags: Tag;
}
export type TableName = keyof TableMap;
export const TABLES: TableName[] = ["tasks", "pages", "captures", "relations", "tags"];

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
