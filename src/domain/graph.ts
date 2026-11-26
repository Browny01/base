import type { Id, Page, Relation } from "./types";

export interface GraphNode {
  id: Id;
  label: string;
  degree: number;
  daily: boolean;
}
export interface GraphLink {
  source: Id;
  target: Id;
}

/** Page graph from link relations. `focus` + `depth` gives a local neighbourhood. */
export function buildGraph(
  pages: Iterable<Page>,
  relations: Iterable<Relation>,
  opts: { focus?: Id; depth?: number; includeOrphans?: boolean } = {},
): { nodes: GraphNode[]; links: GraphLink[] } {
  const live = new Map<Id, Page>();
  for (const p of pages) if (!p.deletedAt && !p.isTemplate) live.set(p.id, p);
  const seen = new Set<string>();
  let links: GraphLink[] = [];
  for (const r of relations) {
    if (r.kind !== "link" || r.deletedAt || !live.has(r.fromId) || !live.has(r.toId) || r.fromId === r.toId) continue;
    const key = r.fromId < r.toId ? `${r.fromId}|${r.toId}` : `${r.toId}|${r.fromId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ source: r.fromId, target: r.toId });
  }
  const adj = new Map<Id, Set<Id>>();
  for (const l of links) {
    (adj.get(l.source) ?? adj.set(l.source, new Set()).get(l.source)!).add(l.target);
    (adj.get(l.target) ?? adj.set(l.target, new Set()).get(l.target)!).add(l.source);
  }
  let ids: Set<Id>;
  if (opts.focus) {
    ids = new Set([opts.focus]);
    let frontier = [opts.focus];
    for (let d = 0; d < (opts.depth ?? 1); d++) {
      const next: Id[] = [];
      for (const id of frontier) for (const n of adj.get(id) ?? []) if (!ids.has(n)) (ids.add(n), next.push(n));
      frontier = next;
    }
    links = links.filter((l) => ids.has(l.source) && ids.has(l.target));
  } else {
    ids = new Set(opts.includeOrphans === false ? [...adj.keys()] : live.keys());
  }
  const nodes: GraphNode[] = [...ids]
    .filter((id) => live.has(id))
    .map((id) => {
      const p = live.get(id)!;
      return { id, label: (p.title || "Untitled").trim(), degree: adj.get(id)?.size ?? 0, daily: !!p.dailyDate };
    });
  return { nodes, links };
}

/** Pages with no links in or out. */
export function orphanIds(pages: Iterable<Page>, relations: Iterable<Relation>): Set<Id> {
  const linked = new Set<Id>();
  for (const r of relations) if (r.kind === "link" && !r.deletedAt) (linked.add(r.fromId), linked.add(r.toId));
  const out = new Set<Id>();
  for (const p of pages) if (!p.deletedAt && !p.isTemplate && !p.dailyDate && !linked.has(p.id)) out.add(p.id);
  return out;
}
