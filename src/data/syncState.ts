import type { WorkspaceSnapshot } from "./store";

export interface SyncLink {
  owner: string;
  revision: string;
  paused?: boolean;
  baseline: WorkspaceSnapshot;
}

let opening: Promise<IDBDatabase> | undefined;
function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("base-cloud-sync", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("links");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = undefined;
    throw error;
  });
}

export async function readLink(id: string): Promise<SyncLink | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("links").objectStore("links").get(id);
    request.onsuccess = () => resolve(request.result as SyncLink | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function writeLink(id: string, link: SyncLink) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("links", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore("links").put(link, id);
  });
}
