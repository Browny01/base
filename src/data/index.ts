import type { StorageAdapter } from "./adapter";
import { IndexedDbAdapter } from "./idb";
import { MemoryAdapter } from "./memory";
import { TauriSqliteAdapter, isTauri } from "./tauri";

export function createDefaultAdapter(): StorageAdapter {
  if (isTauri()) return new TauriSqliteAdapter();
  if (typeof indexedDB !== "undefined") return new IndexedDbAdapter();
  return new MemoryAdapter();
}

export type { StorageAdapter };
