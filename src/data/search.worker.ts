/// <reference lib="webworker" />
import { SearchIndex, type SearchDoc } from "@/domain/search";

export type SearchRequest =
  | { type: "reset"; docs: SearchDoc[] }
  | { type: "upsert"; docs: SearchDoc[] }
  | { type: "remove"; ids: string[] }
  | { type: "search"; reqId: number; query: string; limit: number };

const index = new SearchIndex();

self.onmessage = (e: MessageEvent<SearchRequest>) => {
  const m = e.data;
  switch (m.type) {
    case "reset":
      index.clear();
      for (const d of m.docs) index.upsert(d);
      break;
    case "upsert":
      for (const d of m.docs) index.upsert(d);
      break;
    case "remove":
      for (const id of m.ids) index.remove(id);
      break;
    case "search": {
      const t0 = performance.now();
      const hits = index.search(m.query, m.limit);
      self.postMessage({ reqId: m.reqId, hits, ms: performance.now() - t0 });
      break;
    }
  }
};
