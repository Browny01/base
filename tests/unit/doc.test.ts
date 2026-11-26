import { describe, expect, it } from "vitest";
import { docHeadings, docLinks, docToText, remapDocLinks, textToDoc } from "@/domain/doc";
import { SearchIndex, snippet, tokenize } from "@/domain/search";
import type { DocNode } from "@/domain/types";

const doc: DocNode = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Plan" }] },
    { type: "paragraph", content: [{ type: "text", text: "See " }, { type: "wikiLink", attrs: { pageId: "p2", label: "Roadmap" } }] },
    { type: "taskList", content: [{ type: "taskItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Ship" }] }] }] },
  ],
};

describe("document helpers", () => {
  it("projects to plain text with block breaks and link labels", () => {
    expect(docToText(doc)).toBe("Plan\nSee Roadmap\nShip");
  });
  it("extracts links and headings", () => {
    expect([...docLinks(doc)]).toEqual(["p2"]);
    expect(docHeadings(doc)).toEqual([{ level: 2, text: "Plan", index: 0 }]);
  });
  it("converts Phase 1 plain text into paragraphs", () => {
    expect(docToText(textToDoc("a\n\nb"))).toBe("a\n\nb");
  });
  it("remaps link targets without mutating the source", () => {
    const out = remapDocLinks(doc, new Map([["p2", "new"]]));
    expect([...docLinks(out)]).toEqual(["new"]);
    expect([...docLinks(doc)]).toEqual(["p2"]);
  });
});

describe("search index", () => {
  const idx = new SearchIndex();
  idx.upsert({ id: "a", kind: "page", title: "Systemly roadmap", text: "Ship the onboarding flow before launch", updatedAt: Date.now() });
  idx.upsert({ id: "b", kind: "page", title: "Groceries", text: "Café au lait, onions", updatedAt: Date.now() });
  idx.upsert({ id: "c", kind: "task", title: "Onboarding email", text: "", updatedAt: Date.now() });

  it("tokenizes with diacritics folded", () => {
    expect(tokenize("Café OnBoarding-flow")).toEqual(["cafe", "onboarding", "flow"]);
  });
  it("matches all terms with the last as a prefix and ranks titles higher", () => {
    expect(idx.search("onboard").map((h) => h.id)).toEqual(["c", "a"]);
    expect(idx.search("ship onbo").map((h) => h.id)).toEqual(["a"]);
    expect(idx.search("cafe").map((h) => h.id)).toEqual(["b"]);
    expect(idx.search("nothing")).toEqual([]);
  });
  it("updates and removes documents", () => {
    idx.upsert({ id: "b", kind: "page", title: "Groceries", text: "bread", updatedAt: Date.now() });
    expect(idx.search("onions")).toEqual([]);
    idx.remove("a");
    expect(idx.search("ship")).toEqual([]);
  });
  it("builds snippets around the match", () => {
    expect(snippet("x ".repeat(100) + "needle here", ["needle"])).toContain("needle here");
  });
  it("searches 10k documents quickly", () => {
    const big = new SearchIndex();
    const words = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda".split(" ");
    for (let i = 0; i < 10_000; i++) {
      big.upsert({ id: String(i), kind: "page", title: `Note ${i}`, text: Array.from({ length: 200 }, (_, j) => words[(i * j) % words.length]).join(" ") + ` unique${i}`, updatedAt: 0 });
    }
    const t0 = performance.now();
    const hits = big.search("unique9999");
    const ms = performance.now() - t0;
    expect(hits[0]?.id).toBe("9999");
    expect(ms).toBeLessThan(150);
  });
});
