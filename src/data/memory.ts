import type { Id, TableMap, TableName, Workspace } from "@/domain/types";
import type { StorageAdapter } from "./adapter";

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryAdapter implements StorageAdapter {
  readonly kind = "memory" as const;
  private workspaces = new Map<Id, Workspace>();
  private tables: { [K in TableName]: Map<Id, TableMap[K]> } = {
    tasks: new Map(),
    pages: new Map(),
    captures: new Map(),
  };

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
}
