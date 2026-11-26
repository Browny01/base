import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { FilePlus, FileText } from "lucide-react";
import { createPage, useData } from "@/data/store";
import { navigate } from "@/state/ui";
import { fuzzyFilter } from "@/domain/fuzzy";
import { WIKI_LINK } from "@/domain/doc";
import { pageTitle } from "@/app/routeMeta";
import { suggestionKeyDown, useSuggestion, type SuggestionItem } from "./suggestionStore";

/** Inline link to another page. Shows the target's *current* title; `label` is a snapshot for search/export. */
function WikiLinkView({ node }: NodeViewProps) {
  const pageId = node.attrs.pageId as string;
  const page = useData((s) => s.tables.pages.get(pageId));
  const missing = !page || !!page.deletedAt;
  return (
    <NodeViewWrapper
      as="span"
      className="wikilink"
      data-missing={missing || undefined}
      contentEditable={false}
      onClick={(e: React.MouseEvent) => {
        if (missing) return;
        navigate({ kind: "page", id: pageId }, { newTab: e.metaKey || e.ctrlKey });
      }}
      title={missing ? "This page was deleted" : undefined}
    >
      <FileText size={13} strokeWidth={1.9} />
      {missing ? String(node.attrs.label || "Missing page") : pageTitle(page.title)}
    </NodeViewWrapper>
  );
}

function linkItems(query: string, insert: (id: string, label: string) => void, selfId: string): SuggestionItem[] {
  const pages = [...useData.getState().tables.pages.values()].filter((p) => !p.deletedAt && p.id !== selfId);
  const q = query.trim();
  const ranked = q
    ? fuzzyFilter(pages, q, (p) => [pageTitle(p.title), ...(p.aliases ?? [])].join(" · "), 8).map((r) => r.item)
    : pages.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  const items: SuggestionItem[] = ranked.map((p) => ({ id: p.id, label: pageTitle(p.title), icon: FileText, run: () => insert(p.id, pageTitle(p.title)) }));
  if (q && !ranked.some((p) => p.title.toLowerCase() === q.toLowerCase() || p.aliases?.some((a) => a.toLowerCase() === q.toLowerCase()))) {
    items.push({
      id: "create",
      label: `Create page “${q}”`,
      icon: FilePlus,
      run: () => {
        const page = createPage({ title: q });
        insert(page.id, q);
      },
    });
  }
  return items;
}

export const WikiLink = Node.create<{ pageId: () => string }>({
  name: WIKI_LINK,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addOptions() {
    return { pageId: () => "" };
  },
  addAttributes() {
    return {
      pageId: { default: null, parseHTML: (el) => el.getAttribute("data-page-id"), renderHTML: (a) => ({ "data-page-id": a.pageId }) },
      label: { default: "", parseHTML: (el) => el.textContent ?? "", renderHTML: () => ({}) },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-wikilink]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-wikilink": "" }), `[[${node.attrs.label}]]`];
  },
  renderText({ node }) {
    return `[[${node.attrs.label}]]`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView);
  },
  addProseMirrorPlugins() {
    const self = this;
    // `[[` and `@` both open the page picker.
    return ["[[", "@"].map((char) =>
      Suggestion({
        editor: this.editor,
        char,
        pluginKey: new PluginKey(`wikilink-${char}`),
        allowSpaces: true,
        command: () => {},
        render: () => {
          let range: { from: number; to: number } = { from: 0, to: 0 };
          const insert = (pageId: string, label: string) => {
            self.editor.chain().focus().insertContentAt(range, [{ type: WIKI_LINK, attrs: { pageId, label } }, { type: "text", text: " " }]).run();
            useSuggestion.setState({ open: false });
          };
          const update = (p: { query: string; range: { from: number; to: number }; clientRect?: (() => DOMRect | null) | null }) => {
            range = p.range;
            const items = linkItems(p.query, insert, self.options.pageId());
            useSuggestion.setState({ open: true, kind: "link", items, query: p.query, rect: p.clientRect?.() ?? null, index: 0 });
          };
          return {
            onStart: update,
            onUpdate: update,
            onKeyDown: ({ event }) => suggestionKeyDown(event),
            onExit: () => useSuggestion.setState({ open: false }),
          };
        },
      }),
    );
  },
});
