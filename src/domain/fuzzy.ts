/**
 * Small, allocation-light fuzzy matcher for the command palette.
 * Scores contiguous runs, word starts and prefix matches higher.
 * Returns null when not every query character appears in order.
 */
export interface FuzzyMatch {
  score: number;
  /** Indices into the target that matched, for highlighting. */
  indices: number[];
}

export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, indices: [] };
  const t = target.toLowerCase();

  // Fast path: substring match.
  const sub = t.indexOf(q);
  if (sub !== -1) {
    const indices = Array.from({ length: q.length }, (_, i) => sub + i);
    const wordStart = sub === 0 || /[\s\-_/.]/.test(t[sub - 1] ?? "");
    return { score: 1000 - sub * 2 + (wordStart ? 200 : 0) - (t.length - q.length) * 0.5, indices };
  }

  let score = 0;
  let ti = 0;
  let prev = -2;
  const indices: number[] = [];
  for (let qi = 0; qi < q.length; qi++) {
    const ch = q[qi];
    if (ch === " ") continue;
    let found = -1;
    while (ti < t.length) {
      if (t[ti] === ch) { found = ti; break; }
      ti++;
    }
    if (found === -1) return null;
    const boundary = found === 0 || /[\s\-_/.]/.test(t[found - 1] ?? "");
    score += found === prev + 1 ? 15 : boundary ? 10 : 1;
    score -= Math.min(found - prev - 1, 10) * 0.5;
    indices.push(found);
    prev = found;
    ti++;
  }
  return { score: score - (t.length - indices.length) * 0.1, indices };
}

export function fuzzyFilter<T>(
  items: readonly T[],
  query: string,
  getText: (item: T) => string,
  limit = 50,
): Array<{ item: T; match: FuzzyMatch }> {
  const out: Array<{ item: T; match: FuzzyMatch }> = [];
  for (const item of items) {
    const match = fuzzyMatch(query, getText(item));
    if (match) out.push({ item, match });
  }
  out.sort((a, b) => b.match.score - a.match.score);
  return out.length > limit ? out.slice(0, limit) : out;
}
