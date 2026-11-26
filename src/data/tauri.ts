import type { Id, TableMap, TableName, Workspace } from "@/domain/types";
import type { StorageAdapter } from "./adapter";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * Desktop adapter: records live in SQLite (WAL mode) managed by the Rust side.
 * See src-tauri/src/db.rs. Records cross the bridge as JSON.
 */
export class TauriSqliteAdapter implements StorageAdapter {
  readonly kind = "sqlite" as const;
  private invoke!: Invoke;

  async open() {
    const core = await import("@tauri-apps/api/core");
    this.invoke = core.invoke as Invoke;
    await this.invoke("db_open");
  }
  listWorkspaces() {
    return this.invoke<Workspace[]>("db_list_workspaces");
  }
  putWorkspace(ws: Workspace) {
    return this.invoke<void>("db_put_workspace", { workspace: ws });
  }
  list<T extends TableName>(table: T, workspaceId: Id) {
    return this.invoke<TableMap[T][]>("db_list", { table, workspaceId });
  }
  putMany<T extends TableName>(table: T, records: TableMap[T][]) {
    if (!records.length) return Promise.resolve();
    return this.invoke<void>("db_put_many", { table, records });
  }
  deleteMany(table: TableName, ids: Id[]) {
    if (!ids.length) return Promise.resolve();
    return this.invoke<void>("db_delete_many", { table, ids });
  }
  count(table: TableName, workspaceId: Id) {
    return this.invoke<number>("db_count", { table, workspaceId });
  }
}

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
