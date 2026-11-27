import { Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import {
  Bookmark as BookmarkIcon, ChevronRight, Code2, Columns2, Columns3, FileStack, Heading1, Heading2, Heading3, ImageIcon, Info, Link2, List,
  ListChecks, ListOrdered, Database, Minus, Pilcrow, Quote, RefreshCcw, Sigma, SquareFunction, Table, SquarePlay as YoutubeIcon,
} from "lucide-react";
import { createCollection, createSyncedBlock, useData } from "@/data/store";
import { BUILTIN_TEMPLATES, templateBlocks } from "@/domain/templates";
import { editMath } from "./MathDialog";
import type { LucideIcon } from "lucide-react";
import { fuzzyFilter } from "@/domain/fuzzy";
import { suggestionKeyDown, useSuggestion, type SuggestionItem } from "./suggestionStore";
import { pickImage } from "./AttachmentImage";

interface BlockCommand {
  id: string;
  label: string;
  keywords: string;
  icon: LucideIcon;
  hint?: string;
  group: "Basic" | "Lists" | "Advanced" | "Insert" | "Embeds" | "Templates" | "Synced" | "Databases";
  run: (editor: Editor, range: Range) => void;
}

const chain = (e: Editor, r: Range) => e.chain().focus().deleteRange(r);

export const BLOCK_COMMANDS: BlockCommand[] = [
  { id: "text", label: "Text", keywords: "paragraph plain", icon: Pilcrow, group: "Basic", run: (e, r) => chain(e, r).setParagraph().run() },
  { id: "h1", label: "Heading 1", keywords: "title h1", icon: Heading1, hint: "#", group: "Basic", run: (e, r) => chain(e, r).setHeading({ level: 1 }).run() },
  { id: "h2", label: "Heading 2", keywords: "subtitle h2", icon: Heading2, hint: "##", group: "Basic", run: (e, r) => chain(e, r).setHeading({ level: 2 }).run() },
  { id: "h3", label: "Heading 3", keywords: "h3", icon: Heading3, hint: "###", group: "Basic", run: (e, r) => chain(e, r).setHeading({ level: 3 }).run() },
  { id: "bullet", label: "Bulleted list", keywords: "ul unordered", icon: List, hint: "-", group: "Lists", run: (e, r) => chain(e, r).toggleBulletList().run() },
  { id: "numbered", label: "Numbered list", keywords: "ol ordered", icon: ListOrdered, hint: "1.", group: "Lists", run: (e, r) => chain(e, r).toggleOrderedList().run() },
  { id: "todo", label: "Checklist", keywords: "todo task checkbox", icon: ListChecks, hint: "[]", group: "Lists", run: (e, r) => chain(e, r).toggleTaskList().run() },
  { id: "toggle", label: "Toggle", keywords: "details collapse fold", icon: ChevronRight, group: "Advanced", run: (e, r) => chain(e, r).setDetails().updateAttributes("details", { open: true }).run() },
  { id: "quote", label: "Quote", keywords: "blockquote", icon: Quote, hint: ">", group: "Advanced", run: (e, r) => chain(e, r).toggleBlockquote().run() },
  { id: "callout", label: "Callout", keywords: "note info aside", icon: Info, group: "Advanced", run: (e, r) => chain(e, r).setCallout("info").run() },
  { id: "code", label: "Code block", keywords: "snippet pre", icon: Code2, hint: "```", group: "Advanced", run: (e, r) => chain(e, r).toggleCodeBlock().run() },
  { id: "table", label: "Table", keywords: "grid", icon: Table, group: "Advanced", run: (e, r) => chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "divider", label: "Divider", keywords: "hr rule line separator", icon: Minus, hint: "---", group: "Advanced", run: (e, r) => chain(e, r).setHorizontalRule().run() },
  { id: "image", label: "Image", keywords: "picture photo upload", icon: ImageIcon, group: "Insert", run: (e, r) => {
    chain(e, r).run();
    void pickImage((src, alt) => e.chain().focus().setImage({ src, alt }).run());
  } },
  { id: "columns2", label: "2 columns", keywords: "layout side by side", icon: Columns2, group: "Advanced", run: (e, r) => {
    chain(e, r).insertColumns(2).run();
    // columns › column › paragraph: put the caret in the first column.
    e.commands.setTextSelection(r.from + 3);
  } },
  { id: "columns3", label: "3 columns", keywords: "layout side by side", icon: Columns3, group: "Advanced", run: (e, r) => {
    chain(e, r).insertColumns(3).run();
    // columns › column › paragraph: put the caret in the first column.
    e.commands.setTextSelection(r.from + 3);
  } },
  { id: "math", label: "Equation", keywords: "math latex formula katex block", icon: Sigma, group: "Advanced", run: (e, r) => {
    chain(e, r).run();
    editMath("", true, (latex) => e.chain().focus().insertBlockMath({ latex }).run());
  } },
  { id: "inline-math", label: "Inline formula", keywords: "math latex inline", icon: SquareFunction, group: "Advanced", run: (e, r) => {
    chain(e, r).run();
    editMath("", false, (latex) => e.chain().focus().insertInlineMath({ latex }).run());
  } },
  { id: "bookmark", label: "Bookmark", keywords: "link preview url web card", icon: BookmarkIcon, group: "Embeds", run: (e, r) => chain(e, r).insertContent({ type: "bookmark", attrs: { url: "" } }).run() },
  { id: "video", label: "YouTube video", keywords: "embed youtube video", icon: YoutubeIcon, group: "Embeds", run: (e, r) => chain(e, r).insertContent({ type: "bookmark", attrs: { url: "" } }).run() },
  { id: "synced", label: "Synced block", keywords: "sync reuse transclude mirror", icon: RefreshCcw, group: "Synced", run: (e, r) => {
    const b = createSyncedBlock({ type: "doc", content: [{ type: "paragraph" }] });
    chain(e, r).insertContent({ type: "syncedBlock", attrs: { blockId: b.id } }).run();
  } },
  { id: "database", label: "Database", keywords: "table collection board notion inline", icon: Database, group: "Databases", run: (e, r) => {
    const c = createCollection({ name: "Untitled database" });
    chain(e, r).insertContent([{ type: "databaseView", attrs: { collectionId: c.id, viewId: null } }, { type: "paragraph" }]).run();
  } },
  { id: "link", label: "Link to page", keywords: "wiki page mention reference", icon: Link2, hint: "[[", group: "Insert", run: (e, r) => chain(e, r).insertContent("[[").run() },
];

/** Templates (built-in and user) and existing synced blocks, computed when the menu opens. */
function dynamicCommands(): BlockCommand[] {
  const { tables } = useData.getState();
  const insertBlocks = (blocks: unknown[]) => (e: Editor, r: Range) => chain(e, r).insertContent(blocks as never).run();
  const out: BlockCommand[] = BUILTIN_TEMPLATES.map((t) => ({
    id: `tpl:${t.id}`, label: t.name, keywords: `template ${t.description}`, icon: FileStack, group: "Templates" as const,
    run: (e: Editor, r: Range) => insertBlocks(templateBlocks(t.doc()))(e, r),
  }));
  for (const p of tables.pages.values()) {
    if (!p.isTemplate || p.deletedAt) continue;
    out.push({ id: `tpl:${p.id}`, label: p.title || "Untitled template", keywords: "template", icon: FileStack, group: "Templates", run: (e, r) => insertBlocks(templateBlocks(p.doc))(e, r) });
  }
  for (const c of [...tables.collections.values()].filter((x) => !x.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8)) {
    out.push({
      id: `db:${c.id}`, label: `Linked view: ${c.name}`, keywords: "linked database view embed existing", icon: Database, group: "Databases",
      run: (e, r) => chain(e, r).insertContent([{ type: "databaseView", attrs: { collectionId: c.id, viewId: null } }, { type: "paragraph" }]).run(),
    });
  }
  const synced = [...tables.syncedBlocks.values()].filter((b) => !b.deletedAt && b.content.trim()).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);
  for (const b of synced) {
    out.push({
      id: `sync:${b.id}`, label: `Synced: ${b.content.slice(0, 40).replace(/\s+/g, " ")}`, keywords: "synced block existing", icon: RefreshCcw, group: "Synced",
      run: (e, r) => chain(e, r).insertContent({ type: "syncedBlock", attrs: { blockId: b.id } }).run(),
    });
  }
  return out;
}

export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      Suggestion({
        editor,
        char: "/",
        pluginKey: new PluginKey("slash"),
        startOfLine: false,
        // "/heading 1" style queries; the menu closes itself when nothing matches.
        allowSpaces: true,
        // Don't open inside code blocks.
        allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== "codeBlock",
        command: () => {},
        render: () => {
          let range: Range = { from: 0, to: 0 };
          const update = (p: { query: string; range: Range; clientRect?: (() => DOMRect | null) | null }) => {
            range = p.range;
            const all = [...BLOCK_COMMANDS, ...dynamicCommands()];
            const list = p.query ? fuzzyFilter(all, p.query, (c) => `${c.label} ${c.keywords}`, 24).map((x) => x.item) : all;
            const items: SuggestionItem[] = list.map((c) => ({
              id: c.id,
              label: c.label,
              hint: c.hint,
              icon: c.icon,
              group: p.query ? undefined : c.group,
              run: () => {
                useSuggestion.setState({ open: false });
                c.run(editor, range);
              },
            }));
            const tooLong = p.query.split(" ").length > 3;
            useSuggestion.setState({ open: items.length > 0 && !tooLong, kind: "slash", items, query: p.query, rect: p.clientRect?.() ?? null, index: 0 });
          };
          return {
            onStart: update,
            onUpdate: update,
            onKeyDown: ({ event }) => suggestionKeyDown(event),
            onExit: () => useSuggestion.setState({ open: false }),
          };
        },
      }),
    ];
  },
});
