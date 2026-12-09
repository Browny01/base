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
  /** Phase 6: base currency and manual exchange rates (decimal strings: 1 unit of the code = rate units of the base). */
  finance?: { baseCurrency: string; rates: Record<string, string> };
  /** Phase 6: intended share of tracked time per key (`project:<id>`, `area:<id>`, `goal:<id>`, `skill:<id>`), in percent; and which Insights cards are shown. */
  insights?: { priorities: Record<string, number>; hidden: string[] };
  /** Small PNG used for the workspace mark. */
  iconImage?: string | null;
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
  /** Phase 6: who the task is for (a person in People). */
  assigneeId?: Id | null;
  /** Phase 6: practice task for a skill. */
  skillId?: Id | null;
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
  fullWidth?: boolean;
  sortKey: number;
  // Phase 2.5 / 3 (optional: older records don't have them)
  /** Set for daily notes: one page per local date. */
  dailyDate?: LocalDate | null;
  aliases?: string[];
  isTemplate?: boolean;
  projectId?: Id | null;
  icon?: string | null;
  // Phase 4: journal entries and reviews are pages with journal metadata.
  journalKind?: JournalKind | null;
  /** Entry date; for reviews, the first day of the period. */
  journalDate?: LocalDate | null;
  /** 1 (low) … 5 (high). Also set on daily notes. */
  mood?: number | null;
  energy?: number | null;
  /** Hidden from search, the palette, recents and Home; previews blurred. Not encrypted. */
  private?: boolean;
  /** Phase 5: this page is the body of a database record. */
  recordId?: Id | null;
}

export type JournalKind =
  | "entry" | "gratitude" | "decision" | "achievement" | "lesson" | "milestone"
  | "weekly" | "monthly" | "quarterly" | "yearly";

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

export type EntityType =
  | "task" | "page" | "capture" | "tag" | "project" | "event" | "goal" | "habit" | "routine" | "collection" | "record"
  | "person" | "interaction" | "opportunity" | "skill" | "learning" | "account" | "transaction" | "resource";
/** link: wiki-link/mention · tag: entity tagged with a tag. */
/** link: wiki-link · tag: tagged with · blocks: task `from` blocks task `to`. */
/** ref: a manual association between any two entities (resources ↔ projects, people ↔ pages, …). */
export type RelationKind = "link" | "tag" | "blocks" | "ref";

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
  /** Phase 4: the goal this project serves. */
  goalId?: Id | null;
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
  remote?: { key: string; revision: string; fingerprint: string; readOnly: boolean };
}

/** An overlay calendar: your own (no url) or a read-only ICS subscription. */
export interface ExternalCalendar extends EntityBase {
  provider?: "google" | "caldav";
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
  /** Phase 4: duration habits log tracked minutes when the timer stops. */
  habitId?: Id | null;
  goalId?: Id | null;
  /** Phase 6: study sessions. */
  skillId?: Id | null;
  learningId?: Id | null;
}

// ---------------------------------------------------------------------------
// Phase 4: personal OS

/** Vision → long-term → yearly → quarterly → monthly. Any level can nest under any higher one. */
export type GoalLevel = "vision" | "long" | "year" | "quarter" | "month";
export type GoalStatus = "active" | "planned" | "opportunity" | "achieved" | "paused" | "dropped";

export interface KeyResult {
  id: Id;
  name: string;
  baseline: number;
  target: number;
  current: number;
  unit: string;
}

/** A dated progress update. Kept forever so a goal's history survives edits. */
export interface GoalCheckIn {
  at: Timestamp;
  /** Metric value at the time (quantitative goals). */
  value: number | null;
  note: string;
}

export interface Goal extends EntityBase {
  name: string;
  level: GoalLevel;
  status: GoalStatus;
  parentId: Id | null;
  category: string;
  color: string;
  /** Quantitative goals track a number from baseline to target. */
  metric: { unit: string; baseline: number; target: number; current: number } | null;
  keyResults: KeyResult[];
  startDate: LocalDate | null;
  targetDate: LocalDate | null;
  motivation: string;
  /** Alternative routes to the same outcome. */
  pathways: string;
  notes: string;
  checkIns: GoalCheckIn[];
  archivedAt: Timestamp | null;
  sortKey: number;
}

export type HabitKind = "boolean" | "count" | "duration";
/** daily · specific weekdays · N times per week. */
export type HabitSchedule = { type: "daily" } | { type: "weekdays"; days: number[] } | { type: "weekly"; times: number };

export interface Habit extends EntityBase {
  name: string;
  notes: string;
  kind: HabitKind;
  /** Per day (count: units, duration: minutes, boolean: 1). */
  target: number;
  unit: string;
  schedule: HabitSchedule;
  /** Missed scheduled days per week that don't break a streak. */
  restDays: number;
  category: string;
  color: string;
  goalId: Id | null;
  /** "HH:MM" local; fires while Base is running on scheduled days not yet done. */
  reminderTime: string | null;
  pausedAt: Timestamp | null;
  archivedAt: Timestamp | null;
  sortKey: number;
}

/** One row per habit per day. */
export interface HabitLog extends EntityBase {
  habitId: Id;
  date: LocalDate;
  value: number;
  note: string;
}

export interface RoutineStep {
  id: Id;
  title: string;
  minutes: number | null;
  /** Completing the step logs this habit. */
  habitId: Id | null;
}

export interface Routine extends EntityBase {
  name: string;
  notes: string;
  timeOfDay: "morning" | "midday" | "evening" | "anytime";
  steps: RoutineStep[];
  /** Days the routine was finished. */
  completions: LocalDate[];
  color: string;
  sortKey: number;
}

// ---------------------------------------------------------------------------
// Phase 5: custom databases

export type PropertyType =
  | "title" | "text" | "number" | "currency" | "date" | "dateRange" | "checkbox" | "select" | "multiSelect" | "status"
  | "rating" | "url" | "email" | "person" | "file" | "relation" | "rollup" | "formula" | "progress" | "createdTime" | "modifiedTime";

export interface SelectOption {
  id: Id;
  name: string;
  color: string;
  /** Status options belong to a group. */
  group?: "todo" | "doing" | "done";
}

/** Built-in tables a relation can point at, besides other collections. */
export type BuiltinTarget = "tasks" | "pages" | "projects";

export type RollupFn =
  | "count" | "countValues" | "countUnique" | "empty" | "notEmpty" | "percentEmpty" | "percentNotEmpty"
  | "sum" | "average" | "median" | "min" | "max" | "range" | "earliest" | "latest"
  | "checked" | "unchecked" | "percentChecked" | "showOriginal";

export interface PropertyDef {
  id: Id;
  name: string;
  type: PropertyType;
  description?: string;
  /** select · multiSelect · status */
  options?: SelectOption[];
  /** number · currency · progress */
  decimals?: number;
  numberFormat?: "plain" | "percent";
  /** currency: ISO 4217 code. Values are integers in minor units. */
  currency?: string;
  /** rating (default 5) · progress (default 100) */
  max?: number;
  /** date · dateRange */
  includeTime?: boolean;
  /** relation: a collection id or a built-in table. */
  relation?: { target: Id | BuiltinTarget; reversePropId: Id | null; limit?: 1 | null };
  rollup?: { relationPropId: Id; targetPropId: Id | null; fn: RollupFn };
  formula?: string;
}

/** Stored values by property id. Computed types (formula, rollup, times) aren't stored. */
export type RecordValues = Record<Id, unknown>;

export type FilterOp =
  | "is" | "isNot" | "contains" | "notContains" | "startsWith" | "endsWith"
  | "eq" | "neq" | "gt" | "gte" | "lt" | "lte"
  | "before" | "after" | "onOrBefore" | "onOrAfter" | "pastDays" | "nextDays" | "thisWeek" | "thisMonth"
  | "isEmpty" | "isNotEmpty" | "checked" | "unchecked" | "hasAny" | "hasAll" | "hasNone";

export interface FilterRule {
  id: Id;
  propId: Id;
  op: FilterOp;
  value?: unknown;
}

export type AggregateFn = Exclude<RollupFn, "showOriginal"> | "none";

export type ViewType = "table" | "board" | "list" | "gallery" | "calendar" | "timeline" | "chart" | "tree";

export interface ViewDef {
  id: Id;
  name: string;
  type: ViewType;
  filters: FilterRule[];
  filterMode: "and" | "or";
  sorts: Array<{ propId: Id; dir: "asc" | "desc" }>;
  /** Table · list · board (board requires one). */
  groupBy: Id | null;
  /** Properties shown, in order. Missing properties are hidden. */
  visible: Id[];
  widths: Record<Id, number>;
  /** Footer aggregations (table). */
  aggregates: Record<Id, AggregateFn>;
  /** Row colours when a rule matches; first match wins. */
  formats: Array<{ id: Id; rule: FilterRule; color: string }>;
  /** calendar · timeline */
  datePropId?: Id | null;
  /** timeline: end date (or use a date range for both). */
  endPropId?: Id | null;
  /** gallery: a file property used as the card cover. */
  coverPropId?: Id | null;
  /** tree: a relation to the same collection that points at the parent. */
  parentPropId?: Id | null;
  chart?: { kind: "bar" | "line" | "donut"; xPropId: Id | null; fn: "count" | "sum" | "average"; yPropId: Id | null };
  collapsed?: string[];
}

export interface RecordTemplate {
  id: Id;
  name: string;
  values: RecordValues;
  doc: DocNode | null;
}

/** A custom database. Properties, views and templates live on the collection; records in their own table. */
export interface Collection extends EntityBase {
  name: string;
  icon: string | null;
  color: string;
  description: string;
  properties: PropertyDef[];
  views: ViewDef[];
  templates: RecordTemplate[];
  /** Record page layout: property order and the ones tucked away under "More". */
  layout: { order: Id[]; hidden: Id[] };
  sortKey: number;
  archivedAt: Timestamp | null;
}

export interface DbRecord extends EntityBase {
  collectionId: Id;
  values: RecordValues;
  /** The record's body, created the first time someone writes in it. */
  pageId: Id | null;
  sortKey: number;
}

/** A block whose content lives here and appears in several pages. */
export interface SyncedBlock extends EntityBase {
  doc: DocNode;
  content: string;
}

// ---------------------------------------------------------------------------
// Phase 6: people, learning, finance, resources

export type PersonKind = "person" | "organisation";

export interface Person extends EntityBase {
  kind: PersonKind;
  name: string;
  /** People: the organisation they belong to. */
  orgId: Id | null;
  role: string;
  email: string;
  phone: string;
  website: string;
  location: string;
  /** Relationship categories: built-in (Personal, Client, Lead, …) or custom. */
  categories: string[];
  notes: string;
  birthday: LocalDate | null;
  followUpDate: LocalDate | null;
  followUpNote: string;
  starred: boolean;
  archivedAt: Timestamp | null;
  sortKey: number;
}

export type InteractionKind = "meeting" | "call" | "email" | "message" | "note";

/** Meeting history and contact notes. Meeting notes can live in a page. */
export interface Interaction extends EntityBase {
  personIds: Id[];
  kind: InteractionKind;
  date: LocalDate;
  summary: string;
  pageId: Id | null;
  projectId: Id | null;
}

export type OpportunityStage = "lead" | "qualified" | "proposal" | "negotiation" | "won" | "lost";

export interface Opportunity extends EntityBase {
  name: string;
  stage: OpportunityStage;
  personId: Id | null;
  orgId: Id | null;
  /** Integer minor units. */
  value: number;
  currency: string;
  expectedClose: LocalDate | null;
  /** Set when the opportunity became a project. */
  projectId: Id | null;
  notes: string;
  sortKey: number;
}

export type SkillKind = "skill" | "interest" | "topic";

export interface SkillStep {
  id: Id;
  title: string;
  done: boolean;
  /** Practice task generated from this step. */
  taskId: Id | null;
}

export interface Skill extends EntityBase {
  name: string;
  kind: SkillKind;
  /** 0 (none) … 5 (expert). */
  level: number;
  targetLevel: number;
  /** 1 high · 2 medium · 3 low. */
  priority: 1 | 2 | 3;
  goalId: Id | null;
  projectIds: Id[];
  color: string;
  notes: string;
  /** Research questions / learning objectives, one per line. */
  questions: string;
  roadmap: SkillStep[];
  /** Level changes over time. */
  history: Array<{ at: Timestamp; level: number; note: string }>;
  pageId: Id | null;
  archivedAt: Timestamp | null;
  sortKey: number;
}

export type LearningKind = "book" | "course" | "article" | "video" | "podcast" | "paper" | "other";
export type LearningStatus = "queued" | "active" | "done" | "dropped";

export interface LearningItem extends EntityBase {
  title: string;
  kind: LearningKind;
  status: LearningStatus;
  author: string;
  url: string;
  skillIds: Id[];
  /** Pages, lessons or minutes done, out of `total`. */
  progress: number;
  total: number | null;
  rating: number | null;
  notes: string;
  pageId: Id | null;
  startedAt: LocalDate | null;
  finishedAt: LocalDate | null;
  sortKey: number;
}

export type AccountType = "cash" | "checking" | "savings" | "credit" | "investment" | "property" | "loan" | "other";

export interface Account extends EntityBase {
  name: string;
  type: AccountType;
  currency: string;
  /** Balance before the first transaction, in minor units. */
  opening: number;
  /** Manual valuations (investments, property). The latest one on or before a date wins over transactions. */
  valuations: Array<{ date: LocalDate; value: number }>;
  business: boolean;
  color: string;
  archivedAt: Timestamp | null;
  sortKey: number;
}

export interface Transaction extends EntityBase {
  date: LocalDate;
  /** Signed integer minor units in the account's currency: + money in, − money out. */
  amount: number;
  currency: string;
  accountId: Id | null;
  category: string;
  payee: string;
  notes: string;
  business: boolean;
  projectId: Id | null;
  personId: Id | null;
  recurringId: Id | null;
  /** The other half of a transfer between accounts. Transfers aren't income or spending. */
  transferId: Id | null;
  /** Fingerprint from a CSV import, so re-importing the same file doesn't duplicate rows. */
  importKey?: string | null;
}

export interface Budget extends EntityBase {
  category: string;
  /** Monthly limit in minor units of `currency`. */
  amount: number;
  currency: string;
}

export type RecurringKind = "subscription" | "bill" | "income";

export interface RecurringItem extends EntityBase {
  name: string;
  kind: RecurringKind;
  /** Signed minor units, like transactions. */
  amount: number;
  currency: string;
  accountId: Id | null;
  category: string;
  recurrence: Recurrence;
  nextDate: LocalDate;
  active: boolean;
  business: boolean;
  projectId: Id | null;
  url: string;
  notes: string;
}

export interface SavingsGoal extends EntityBase {
  name: string;
  target: number;
  currency: string;
  /** Progress follows this account's balance; otherwise `saved`. */
  accountId: Id | null;
  saved: number;
  targetDate: LocalDate | null;
  goalId: Id | null;
  color: string;
}

export type ResourceKind = "file" | "link" | "snippet" | "note";

export interface Resource extends EntityBase {
  kind: ResourceKind;
  title: string;
  url: string;
  /** Content-addressed attachment (SHA-256); identical files are stored once. */
  attachmentId: string | null;
  fileName: string;
  mime: string;
  size: number;
  /** Snippet code or note text. */
  content: string;
  language: string;
  description: string;
  tags: string[];
  collection: string;
  starred: boolean;
  sortKey: number;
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
  goals: Goal;
  habits: Habit;
  habitLogs: HabitLog;
  routines: Routine;
  collections: Collection;
  dbRecords: DbRecord;
  people: Person;
  interactions: Interaction;
  opportunities: Opportunity;
  skills: Skill;
  learningItems: LearningItem;
  accounts: Account;
  transactions: Transaction;
  budgets: Budget;
  recurring: RecurringItem;
  savingsGoals: SavingsGoal;
  resources: Resource;
}
export type TableName = keyof TableMap;
export const TABLES: TableName[] = ["tasks", "pages", "captures", "relations", "tags", "projects", "milestones", "events", "timeEntries", "syncedBlocks", "areas", "calendars", "goals", "habits", "habitLogs", "routines", "collections", "dbRecords",
  "people", "interactions", "opportunities", "skills", "learningItems", "accounts", "transactions", "budgets", "recurring", "savingsGoals", "resources"];
/** Tables added in Phase 6 (schema v8). */
export const PHASE6_TABLES: TableName[] = ["people", "interactions", "opportunities", "skills", "learningItems", "accounts", "transactions", "budgets", "recurring", "savingsGoals", "resources"];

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
