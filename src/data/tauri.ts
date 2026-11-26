import type { Activity, BackupMeta, Id, PageVersion, TableMap, TableName, Workspace } from "@/domain/types";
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
  putAttachment(id: Id, bytes: Uint8Array, mime: string) {
    return this.invoke<void>("db_put_attachment", { id, mime, dataBase64: toBase64(bytes) });
  }
  async getAttachment(id: Id) {
    const row = await this.invoke<{ mime: string; dataBase64: string } | null>("db_get_attachment", { id });
    return row ? { mime: row.mime, bytes: fromBase64(row.dataBase64) } : null;
  }
  putActivity(rows: Activity[]) {
    if (!rows.length) return Promise.resolve();
    return this.invoke<void>("db_put_activity", { rows });
  }
  listActivity(entityId: Id, limit: number) {
    return this.invoke<Activity[]>("db_list_activity", { entityId, limit });
  }
  readWorkspaceCache(id: Id) {
    return this.invoke<string | null>("db_read_cache", { workspaceId: id });
  }
  writeWorkspaceCache(id: Id, json: string) {
    return this.invoke<void>("db_write_cache", { workspaceId: id, json });
  }
  putPageVersion(v: PageVersion) {
    return this.invoke<void>("db_put_page_version", { version: v });
  }
  listPageVersions(pageId: Id, limit: number) {
    return this.invoke<PageVersion[]>("db_list_page_versions", { pageId, limit });
  }
  putBackup(meta: BackupMeta, json: string) {
    return this.invoke<void>("backup_write", { meta, json });
  }
  listBackups() {
    return this.invoke<BackupMeta[]>("backup_list");
  }
  readBackup(id: Id) {
    return this.invoke<string | null>("backup_read", { id });
  }
  deleteBackup(id: Id) {
    return this.invoke<void>("backup_delete", { id });
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
