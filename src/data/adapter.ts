import type { Activity, BackupMeta, Id, PageVersion, TableMap, TableName, Workspace } from "@/domain/types";

/**
 * Platform storage boundary. Domain code and stores only talk to this interface.
 * - Web: IndexedDB (idb.ts)
 * - Desktop: SQLite through Tauri commands (tauri.ts)
 * - Tests: in-memory (memory.ts)
 * Every multi-record write is a single transaction.
 */
export interface StorageAdapter {
  readonly kind: "indexeddb" | "sqlite" | "memory";
  open(): Promise<void>;
  listWorkspaces(): Promise<Workspace[]>;
  putWorkspace(ws: Workspace): Promise<void>;
  list<T extends TableName>(table: T, workspaceId: Id): Promise<TableMap[T][]>;
  putMany<T extends TableName>(table: T, records: TableMap[T][]): Promise<void>;
  /** Permanent deletion. Normal UI deletes are soft (deletedAt). */
  deleteMany(table: TableName, ids: Id[]): Promise<void>;
  count(table: TableName, workspaceId: Id): Promise<number>;

  /** Content-addressed binary storage (id = SHA-256 of the bytes). */
  putAttachment(id: Id, bytes: Uint8Array, mime: string): Promise<void>;
  getAttachment(id: Id): Promise<{ bytes: Uint8Array; mime: string } | null>;

  /** Append-only history; queried per entity, never loaded wholesale. */
  putActivity(rows: Activity[]): Promise<void>;
  listActivity(entityId: Id, limit: number): Promise<Activity[]>;

  /**
   * Startup cache: one JSON value per workspace, read in a single call. It only
   * speeds up the first paint; the tables stay the source of truth.
   */
  readWorkspaceCache(workspaceId: Id): Promise<string | null>;
  writeWorkspaceCache(workspaceId: Id, json: string): Promise<void>;

  /** Page snapshots for version history. */
  putPageVersion(v: PageVersion): Promise<void>;
  listPageVersions(pageId: Id, limit: number): Promise<PageVersion[]>;

  /** Backups are JSON snapshots stored outside the live tables. */
  putBackup(meta: BackupMeta, json: string): Promise<void>;
  listBackups(): Promise<BackupMeta[]>;
  readBackup(id: Id): Promise<string | null>;
  deleteBackup(id: Id): Promise<void>;
}
