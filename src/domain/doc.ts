import type { DocNode, Id } from "./types";

/** Block-level node types: text inside them is separated by newlines. */
const BLOCKS = new Set([
  "paragraph", "heading", "blockquote", "codeBlock", "listItem", "taskItem", "callout",
  "details", "detailsSummary", "detailsContent", "tableCell", "tableHeader", "tableRow", "horizontalRule",
  "bookmark", "youtube", "blockMath", "column", "syncedBlock", "databaseView",
]);

export const WIKI_LINK = "wikiLink";

function walk(node: DocNode, visit: (n: DocNode) => void) {
  visit(node);
  if (node.content) for (const c of node.content) walk(c, visit);
}

/** Plain-text projection used for search, previews and word counts. */
export function docToText(doc: DocNode | null | undefined): string {
  if (!doc) return "";
  const out: string[] = [];
  const rec = (n: DocNode) => {
    if (n.type === "text") out.push(n.text ?? "");
    else if (n.type === WIKI_LINK) out.push(String(n.attrs?.label ?? ""));
    else if (n.type === "hardBreak") out.push("\n");
    else if (n.type === "image") out.push(String(n.attrs?.alt ?? ""));
    else if (n.type === "bookmark") out.push([n.attrs?.title, n.attrs?.description, n.attrs?.url].filter(Boolean).join(" "));
    else if (n.type === "youtube") out.push(String(n.attrs?.title ?? ""));
    else if (n.type === "inlineMath" || n.type === "blockMath") out.push(String(n.attrs?.latex ?? ""));
    if (n.type === "paragraph" && !n.content?.length) out.push("\n");
    if (n.content) for (const c of n.content) rec(c);
    if (BLOCKS.has(n.type) && out.length && !out[out.length - 1]!.endsWith("\n")) out.push("\n");
  };
  rec(doc);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}

/** Ids of pages this document links to (wiki-links and mentions). */
export function docLinks(doc: DocNode | null | undefined): Set<Id> {
  const ids = new Set<Id>();
  if (doc) walk(doc, (n) => {
    if (n.type === WIKI_LINK && typeof n.attrs?.pageId === "string") ids.add(n.attrs.pageId);
  });
  return ids;
}

export interface Heading {
  level: number;
  text: string;
  /** Index among the document's headings, for scrolling to it. */
  index: number;
}

export function docHeadings(doc: DocNode | null | undefined): Heading[] {
  const out: Heading[] = [];
  if (doc) walk(doc, (n) => {
    if (n.type === "heading") {
      const text = docToText({ type: "doc", content: n.content ?? [] });
      if (text) out.push({ level: Number(n.attrs?.level ?? 1), text, index: out.length });
    }
  });
  return out;
}

/** Converts Phase 1 plain-text pages into paragraphs. */
export function textToDoc(text: string): DocNode {
  const paras = text.split(/\n/);
  return {
    type: "doc",
    content: paras.map((p) => (p ? { type: "paragraph", content: [{ type: "text", text: p }] } : { type: "paragraph" })),
  };
}

/** Deep-copies a document, rewriting wiki-link targets (used when importing with new ids). */
export function remapDocLinks(doc: DocNode | null, map: Map<Id, Id>): DocNode | null {
  if (!doc) return doc;
  const copy = (n: DocNode): DocNode => {
    const next: DocNode = { ...n };
    if (n.type === WIKI_LINK && typeof n.attrs?.pageId === "string") {
      next.attrs = { ...n.attrs, pageId: map.get(n.attrs.pageId) ?? n.attrs.pageId };
    }
    if (n.type === "syncedBlock" && typeof n.attrs?.blockId === "string") {
      next.attrs = { ...n.attrs, blockId: map.get(n.attrs.blockId) ?? n.attrs.blockId };
    }
    if (n.type === "databaseView" && typeof n.attrs?.collectionId === "string") {
      next.attrs = { ...n.attrs, collectionId: map.get(n.attrs.collectionId) ?? n.attrs.collectionId };
    }
    if (n.content) next.content = n.content.map(copy);
    return next;
  };
  return copy(doc);
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
