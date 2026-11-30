import type { Activity, BackupMeta, Id, PageVersion, TableMap, TableName, Workspace } from "@/domain/types";
import type { StorageAdapter } from "./adapter";

const DB_NAME = "base";
const DB_VERSION = 8;

const entityStore = (db: IDBDatabase, name: string) => {
  const store = db.createObjectStore(name, { keyPath: "id" });
  store.createIndex("workspaceId", "workspaceId", { unique: false });
};

/** Incremental migrations, keyed by the version they upgrade *to*. Never edit a shipped one. */
const MIGRATIONS: Record<number, (db: IDBDatabase) => void> = {
  1: (db) => {
    db.createObjectStore("workspaces", { keyPath: "id" });
    for (const t of ["tasks", "pages", "captures"]) entityStore(db, t);
  },
  2: (db) => {
    entityStore(db, "relations");
    entityStore(db, "tags");
    db.createObjectStore("attachments", { keyPath: "id" });
    db.createObjectStore("activity", { keyPath: "id" }).createIndex("entityId", "entityId", { unique: false });
    db.createObjectStore("backups", { keyPath: "id" });
    db.createObjectStore("backupData");
  },
  3: (db) => {
    for (const t of ["projects", "milestones", "events", "timeEntries", "syncedBlocks"]) entityStore(db, t);
    db.createObjectStore("pageVersions", { keyPath: "id" }).createIndex("pageId", "pageId", { unique: false });
  },
  4: (db) => {
    db.createObjectStore("workspaceCache");
  },
  5: (db) => {
    entityStore(db, "areas");
    entityStore(db, "calendars");
  },
  6: (db) => {
    for (const t of ["goals", "habits", "habitLogs", "routines"]) entityStore(db, t);
  },
  7: (db) => {
    entityStore(db, "collections");
    entityStore(db, "dbRecords");
  },
  8: (db) => {
    for (const t of ["people", "interactions", "opportunities", "skills", "learningItems", "accounts", "transactions", "budgets", "recurring", "savingsGoals", "resources"]) entityStore(db, t);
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
      open.onsuccess = () => {
        // Another tab upgrading the schema: close so it isn't blocked.
        open.result.onversionchange = () => open.result.close();
        resolve(open.result);
      };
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

  async putAttachment(id: Id, bytes: Uint8Array, mime: string) {
    const tx = this.conn.transaction("attachments", "readwrite");
    tx.objectStore("attachments").put({ id, bytes, mime, createdAt: Date.now() });
    await done(tx);
  }

  async getAttachment(id: Id) {
    const tx = this.conn.transaction("attachments", "readonly");
    const row = (await req(tx.objectStore("attachments").get(id))) as { bytes: Uint8Array; mime: string } | undefined;
    return row ? { bytes: row.bytes, mime: row.mime } : null;
  }

  async putActivity(rows: Activity[]) {
    if (!rows.length) return;
    const tx = this.conn.transaction("activity", "readwrite");
    for (const r of rows) tx.objectStore("activity").put(r);
    await done(tx);
  }

  async listActivity(entityId: Id, limit: number) {
    const tx = this.conn.transaction("activity", "readonly");
    const rows = (await req(tx.objectStore("activity").index("entityId").getAll(IDBKeyRange.only(entityId)))) as Activity[];
    return rows.sort((a, b) => b.at - a.at).slice(0, limit);
  }

  async readWorkspaceCache(id: Id) {
    const tx = this.conn.transaction("workspaceCache", "readonly");
    return ((await req(tx.objectStore("workspaceCache").get(id))) as string | undefined) ?? null;
  }

  async writeWorkspaceCache(id: Id, json: string) {
    const tx = this.conn.transaction("workspaceCache", "readwrite");
    tx.objectStore("workspaceCache").put(json, id);
    await done(tx);
  }

  async putPageVersion(v: PageVersion) {
    const tx = this.conn.transaction("pageVersions", "readwrite");
    tx.objectStore("pageVersions").put(v);
    await done(tx);
  }

  async listPageVersions(pageId: Id, limit: number) {
    const tx = this.conn.transaction("pageVersions", "readonly");
    const rows = (await req(tx.objectStore("pageVersions").index("pageId").getAll(IDBKeyRange.only(pageId)))) as PageVersion[];
    return rows.sort((a, b) => b.at - a.at).slice(0, limit);
  }

  async putBackup(meta: BackupMeta, json: string) {
    const tx = this.conn.transaction(["backups", "backupData"], "readwrite");
    tx.objectStore("backups").put(meta);
    tx.objectStore("backupData").put(json, meta.id);
    await done(tx);
  }

  async listBackups() {
    const tx = this.conn.transaction("backups", "readonly");
    const rows = (await req(tx.objectStore("backups").getAll())) as BackupMeta[];
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  }

  async readBackup(id: Id) {
    const tx = this.conn.transaction("backupData", "readonly");
    return ((await req(tx.objectStore("backupData").get(id))) as string | undefined) ?? null;
  }

  async deleteBackup(id: Id) {
    const tx = this.conn.transaction(["backups", "backupData"], "readwrite");
    tx.objectStore("backups").delete(id);
    tx.objectStore("backupData").delete(id);
    await done(tx);
  }
}
