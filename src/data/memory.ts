import type { Activity, BackupMeta, Id, PageVersion, TableMap, TableName, Workspace } from "@/domain/types";
import { TABLES } from "@/domain/types";
import type { StorageAdapter } from "./adapter";

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryAdapter implements StorageAdapter {
  readonly kind = "memory" as const;
  private workspaces = new Map<Id, Workspace>();
  private tables = Object.fromEntries(TABLES.map((t) => [t, new Map()])) as { [K in TableName]: Map<Id, TableMap[K]> };
  private attachments = new Map<Id, { bytes: Uint8Array; mime: string }>();
  private activity: Activity[] = [];
  private versions: PageVersion[] = [];
  private cache = new Map<Id, string>();
  private backups = new Map<Id, { meta: BackupMeta; json: string }>();

  async open() {}
  async listWorkspaces() {
    return [...this.workspaces.values()].map(clone);
  }
  async putWorkspace(ws: Workspace) {
    this.workspaces.set(ws.id, clone(ws));
  }
  async list<T extends TableName>(table: T, workspaceId: Id) {
    const map = this.tables[table] as Map<Id, TableMap[T]>;
    return [...map.values()].filter((r) => r.workspaceId === workspaceId).map(clone);
  }
  async putMany<T extends TableName>(table: T, records: TableMap[T][]) {
    const map = this.tables[table] as Map<Id, TableMap[T]>;
    for (const r of records) map.set(r.id, clone(r));
  }
  async deleteMany(table: TableName, ids: Id[]) {
    for (const id of ids) this.tables[table].delete(id);
  }
  async count(table: TableName, workspaceId: Id) {
    return (await this.list(table, workspaceId)).length;
  }
  async putAttachment(id: Id, bytes: Uint8Array, mime: string) {
    this.attachments.set(id, { bytes: bytes.slice(), mime });
  }
  async getAttachment(id: Id) {
    return this.attachments.get(id) ?? null;
  }
  async putActivity(rows: Activity[]) {
    this.activity.push(...rows.map(clone));
  }
  async listActivity(entityId: Id, limit: number) {
    return this.activity.filter((a) => a.entityId === entityId).sort((a, b) => b.at - a.at).slice(0, limit);
  }
  async readWorkspaceCache(id: Id) {
    return this.cache.get(id) ?? null;
  }
  async writeWorkspaceCache(id: Id, json: string) {
    this.cache.set(id, json);
  }
  async putPageVersion(v: PageVersion) {
    this.versions.push(clone(v));
  }
  async listPageVersions(pageId: Id, limit: number) {
    return this.versions.filter((v) => v.pageId === pageId).sort((a, b) => b.at - a.at).slice(0, limit).map(clone);
  }
  async putBackup(meta: BackupMeta, json: string) {
    this.backups.set(meta.id, { meta: clone(meta), json });
  }
  async listBackups() {
    return [...this.backups.values()].map((b) => b.meta).sort((a, b) => b.createdAt - a.createdAt);
  }
  async readBackup(id: Id) {
    return this.backups.get(id)?.json ?? null;
  }
  async deleteBackup(id: Id) {
    this.backups.delete(id);
  }
}
