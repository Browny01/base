/**
 * In-memory inverted index for offline full-text search.
 * Pure and synchronous; runs inside a Web Worker in the app (src/data/search.worker.ts).
 *
 * - Tokens: lower-cased Unicode letter/number runs, diacritics stripped.
 * - Query: every token must match (AND); the last token matches as a prefix.
 * - Score: title hits weigh 4×, then term frequency, then recency.
 */
export interface SearchDoc {
  id: string;
  kind: "page" | "task";
  title: string;
  text: string;
  updatedAt: number;
}

export interface SearchHit {
  id: string;
  kind: SearchDoc["kind"];
  title: string;
  snippet: string;
  score: number;
}

const TOKEN = /[\p{L}\p{N}]+/gu;

export function normalise(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function tokenize(s: string): string[] {
  return normalise(s).match(TOKEN) ?? [];
}

export class SearchIndex {
  private docs = new Map<string, SearchDoc>();
  /** token → (docId → weighted frequency) */
  private postings = new Map<string, Map<string, number>>();
  private docTokens = new Map<string, string[]>();
  private sortedTokens: string[] | null = null;

  get size() {
    return this.docs.size;
  }

  upsert(doc: SearchDoc) {
    this.remove(doc.id);
    this.docs.set(doc.id, doc);
    const weights = new Map<string, number>();
    for (const t of tokenize(doc.title)) weights.set(t, (weights.get(t) ?? 0) + 4);
    for (const t of tokenize(doc.text)) weights.set(t, (weights.get(t) ?? 0) + 1);
    for (const [t, w] of weights) {
      let p = this.postings.get(t);
      if (!p) {
        p = new Map();
        this.postings.set(t, p);
        this.sortedTokens = null;
      }
      p.set(doc.id, w);
    }
    this.docTokens.set(doc.id, [...weights.keys()]);
  }

  remove(id: string) {
    const tokens = this.docTokens.get(id);
    if (!tokens) return;
    for (const t of tokens) {
      const p = this.postings.get(t);
      p?.delete(id);
      if (p && !p.size) {
        this.postings.delete(t);
        this.sortedTokens = null;
      }
    }
    this.docTokens.delete(id);
    this.docs.delete(id);
  }

  clear() {
    this.docs.clear();
    this.postings.clear();
    this.docTokens.clear();
    this.sortedTokens = null;
  }

  /** Tokens starting with `prefix`, via binary search over a lazily sorted token list. */
  private prefixTokens(prefix: string): string[] {
    if (!this.sortedTokens) this.sortedTokens = [...this.postings.keys()].sort();
    const arr = this.sortedTokens;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid]! < prefix) lo = mid + 1;
      else hi = mid;
    }
    const out: string[] = [];
    for (let i = lo; i < arr.length && arr[i]!.startsWith(prefix) && out.length < 200; i++) out.push(arr[i]!);
    return out;
  }

  search(query: string, limit = 20): SearchHit[] {
    const terms = tokenize(query);
    if (!terms.length) return [];
    let scores: Map<string, number> | null = null;
    terms.forEach((term, i) => {
      const isLast = i === terms.length - 1;
      const candidates = isLast ? this.prefixTokens(term) : this.postings.has(term) ? [term] : [];
      const termScores = new Map<string, number>();
      for (const tok of candidates) {
        const exact = tok === term ? 1.5 : 1;
        for (const [id, w] of this.postings.get(tok)!) termScores.set(id, Math.max(termScores.get(id) ?? 0, w * exact));
      }
      if (!scores) scores = termScores;
      else {
        const next = new Map<string, number>();
        for (const [id, s] of scores) {
          const add = termScores.get(id);
          if (add !== undefined) next.set(id, s + add);
        }
        scores = next;
      }
    });
    const final = scores as Map<string, number> | null;
    if (!final?.size) return [];
    const now = Date.now();
    const ranked = [...final.entries()]
      .map(([id, s]) => {
        const d = this.docs.get(id)!;
        const ageDays = Math.max(0, (now - d.updatedAt) / 86_400_000);
        return { id, score: s + 1 / (1 + ageDays / 30) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return ranked.map(({ id, score }) => {
      const d = this.docs.get(id)!;
      return { id, kind: d.kind, title: d.title, snippet: snippet(d.text, terms), score };
    });
  }
}

/** ~120 chars of context around the first matching term. */
export function snippet(text: string, terms: string[], radius = 60): string {
  if (!text) return "";
  const norm = normalise(text);
  let at = -1;
  for (const t of terms) {
    const i = norm.search(new RegExp(`(^|[^\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u"));
    if (i !== -1) {
      at = i + (/[\p{L}\p{N}]/u.test(norm[i]!) ? 0 : 1);
      break;
    }
  }
  if (at === -1) return text.slice(0, radius * 2).replace(/\s+/g, " ").trim();
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + radius);
  return (start > 0 ? "…" : "") + text.slice(start, end).replace(/\s+/g, " ").trim() + (end < text.length ? "…" : "");
}
