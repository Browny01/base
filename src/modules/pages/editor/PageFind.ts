import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";

export const pageFindKey = new PluginKey<DecorationSet>("pageFind");

export const PageFindExtension = Extension.create({
  name: "pageFind",
  addProseMirrorPlugins() {
    return [new Plugin({
      key: pageFindKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (transaction, previous) =>
          transaction.getMeta(pageFindKey) ?? previous.map(transaction.mapping, transaction.doc),
      },
      props: { decorations: (state) => pageFindKey.getState(state) },
    })];
  },
});

export function pageMatches(doc: Node, query: string) {
  const matches: { from: number; to: number }[] = [];
  if (!query.trim()) return matches;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  doc.descendants((node, position) => {
    if (!node.isTextblock) return;
    let run = "";
    let start = position + 1;
    const flush = () => {
      for (const match of run.matchAll(pattern)) {
        matches.push({ from: start + match.index, to: start + match.index + match[0].length });
      }
      run = "";
    };
    node.forEach((child, offset) => {
      if (child.isText) {
        if (!run) start = position + 1 + offset;
        run += child.text ?? "";
      } else {
        flush();
      }
    });
    flush();
    return false;
  });
  return matches;
}
