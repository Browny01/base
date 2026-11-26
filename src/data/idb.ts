import type { Id, TableMap, TableName, Workspace } from "@/domain/types";
import { TABLES } from "@/domain/types";
import type { StorageAdapter } from "./adapter";

const DB_NAME = "base";
const DB_VERSION = 1;

/** Incremental migrations, keyed by the version they upgrade *to*. */
const MIGRATIONS: Record<number, (db: IDBDatabase) => void> = {
  1: (db) => {
    db.createObjectStore("workspaces", { keyPath: "id" });
    for (const t of TABLES) {
      const store = db.createObjectStore(t, { keyPath: "id" });
      store.createIndex("workspaceId", "workspaceId", { unique: false });
    }
  },
};

const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });

export class IndexedDbAdapter implements StorageAdapter {
  readonly kind = "indexeddb" as const;
  private db: IDBDatabase | null = null;

  constructor(private readonly name = DB_NAME, private readonly factory: IDBFactory = indexedDB) {}

  async open() {
    if (this.db) return;
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = this.factory.open(this.name, DB_VERSION);
      open.onupgradeneeded = (e) => {
        const db = open.result;
        for (let v = e.oldVersion + 1; v <= DB_VERSION; v++) MIGRATIONS[v]?.(db);
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error("Base is open in another tab with an older version."));
    });
    // Ask the browser not to evict local data under storage pressure.
    void navigator.storage?.persist?.().catch(() => {});
  }

  private get conn() {
    if (!this.db) throw new Error("Storage not open");
    return this.db;
  }

  async listWorkspaces() {
    const tx = this.conn.transaction("workspaces", "readonly");
    return req(tx.objectStore("workspaces").getAll() as IDBRequest<Workspace[]>);
  }

  async putWorkspace(ws: Workspace) {
    const tx = this.conn.transaction("workspaces", "readwrite");
    tx.objectStore("workspaces").put(ws);
    await done(tx);
  }

  async list<T extends TableName>(table: T, workspaceId: Id) {
    const tx = this.conn.transaction(table, "readonly");
    const index = tx.objectStore(table).index("workspaceId");
    return req(index.getAll(IDBKeyRange.only(workspaceId)) as IDBRequest<TableMap[T][]>);
  }

  async putMany<T extends TableName>(table: T, records: TableMap[T][]) {
    if (!records.length) return;
    const tx = this.conn.transaction(table, "readwrite");
    const store = tx.objectStore(table);
    for (const r of records) store.put(r);
    await done(tx);
  }

  async deleteMany(table: TableName, ids: Id[]) {
    if (!ids.length) return;
    const tx = this.conn.transaction(table, "readwrite");
    const store = tx.objectStore(table);
    for (const id of ids) store.delete(id);
    await done(tx);
  }

  async count(table: TableName, workspaceId: Id) {
    const tx = this.conn.transaction(table, "readonly");
    return req(tx.objectStore(table).index("workspaceId").count(IDBKeyRange.only(workspaceId)));
  }
}
