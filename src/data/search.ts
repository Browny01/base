import type { SearchDoc, SearchHit } from "@/domain/search";
import type { Page, Task } from "@/domain/types";
import { onCommit, onWorkspaceLoaded, useData } from "./store";
import type { SearchRequest } from "./search.worker";

/**
 * Full-text search client. The index lives in a Web Worker so indexing and
 * querying never block typing or scrolling. It mirrors the active workspace's
 * pages and tasks and is updated incrementally from store commits.
 */

let worker: Worker | null = null;
let reqSeq = 0;
const pending = new Map<number, (hits: SearchHit[]) => void>();

const pageDoc = (p: Page): SearchDoc => ({ id: p.id, kind: "page", title: p.title || "Untitled", text: p.content, updatedAt: p.updatedAt });
const taskDoc = (t: Task): SearchDoc => ({ id: t.id, kind: "task", title: t.title, text: t.notes, updatedAt: t.updatedAt });

function post(msg: SearchRequest) {
  worker?.postMessage(msg);
}

function reindexAll() {
  const { tables } = useData.getState();
  const docs: SearchDoc[] = [];
  for (const p of tables.pages.values()) if (!p.deletedAt && !p.private) docs.push(pageDoc(p));
  for (const t of tables.tasks.values()) if (!t.deletedAt) docs.push(taskDoc(t));
  post({ type: "reset", docs });
}

export function startSearchIndex() {
  if (worker || typeof Worker === "undefined") return;
  worker = new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ reqId: number; hits: SearchHit[] }>) => {
    pending.get(e.data.reqId)?.(e.data.hits);
    pending.delete(e.data.reqId);
  };
  onWorkspaceLoaded(reindexAll);
  onCommit((changes) => {
    const upserts: SearchDoc[] = [];
    const removes: string[] = [];
    for (const c of changes) {
      if (c.table !== "pages" && c.table !== "tasks") continue;
      const rec = c.after;
      const id = (c.after ?? c.before)!.id;
      if (!rec || rec.deletedAt || (c.table === "pages" && (rec as Page).private)) removes.push(id);
      else upserts.push(c.table === "pages" ? pageDoc(rec as Page) : taskDoc(rec as Task));
    }
    if (upserts.length) post({ type: "upsert", docs: upserts });
    if (removes.length) post({ type: "remove", ids: removes });
  });
  if (useData.getState().activeWorkspaceId) reindexAll();
}

export function searchContent(query: string, limit = 20): Promise<SearchHit[]> {
  if (!worker || !query.trim()) return Promise.resolve([]);
  const reqId = ++reqSeq;
  return new Promise((resolve) => {
    pending.set(reqId, resolve);
    post({ type: "search", reqId, query, limit });
  });
}
