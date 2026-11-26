import type { Id, TableMap, TableName, Workspace } from "@/domain/types";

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
}
