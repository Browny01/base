import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Placeholder } from "@tiptap/extensions";
import { Bold, Code, Italic, Link2, Strikethrough, Unlink } from "lucide-react";
import { NodeSelection } from "@tiptap/pm/state";
import { navigate } from "@/state/ui";
import { savePageDoc, useData, ensurePageDoc } from "@/data/store";
import type { DocNode } from "@/domain/types";
import { PageFindExtension } from "./PageFind";
import { WikiLink } from "./WikiLink";
import { Callout } from "./Callout";
import { AttachmentImage } from "./AttachmentImage";
import { SlashCommand } from "./SlashCommand";
import { SuggestionPopup } from "./SuggestionPopup";
import { DragHandle } from "./DragHandle";
import { Column, Columns } from "./Columns";
import { Bookmark, PasteEmbeds, Youtube } from "./Embeds";
import { SyncedBlock } from "./SyncedBlock";
import { DatabaseEmbed } from "./DatabaseEmbed";
import { MathDialog, editMath } from "./MathDialog";
import { Mathematics } from "@tiptap/extension-mathematics";
import "katex/dist/katex.min.css";
import "./editor.css";

const SAVE_DELAY = 400;

export interface BlockEditorHandle {
  editor: Editor;
  focusStart: () => void;
  /** Appends blocks at the end of the document; they save like typed content. */
  append: (nodes: DocNode[]) => void;
}

/**
 * Block editor for a page. Saves the document (and its link relations) after a
 * short pause, on blur, when the window is hidden and on unmount.
 */
export function BlockEditor({
  pageId,
  onReady,
  onArrowUpAtStart,
}: {
  pageId: string;
  onReady?: (h: BlockEditorHandle) => void;
  onArrowUpAtStart?: () => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The editor starts from the stored document, so that version counts as already adopted.
  const lastSaved = useRef<DocNode | null>(useData.getState().tables.pages.get(pageId)?.doc ?? null);
  const dirty = useRef(false);
  const editorRef = useRef<Editor | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  const flush = () => {
    clearTimeout(timer.current);
    const ed = editorRef.current;
    if (!dirty.current || !ed || ed.isDestroyed) return;
    dirty.current = false;
    const doc = ed.getJSON() as DocNode;
    lastSaved.current = doc;
    savePageDoc(pageId, doc);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["base-memory"] },
        dropcursor: { color: "var(--accent)", width: 2 },
      }),
      PageFindExtension,
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Details.configure({ persist: true, openWithoutDelay: true, HTMLAttributes: { class: "toggle" } }),
      DetailsSummary,
      DetailsContent,
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === "heading" ? "Heading" : "Type / for blocks, [[ to link a page"),
        includeChildren: false,
      }),
      Callout,
      AttachmentImage,
      WikiLink.configure({ pageId: () => pageId }),
      SlashCommand,
      Columns,
      Column,
      Bookmark,
      Youtube,
      PasteEmbeds,
      SyncedBlock,
      DatabaseEmbed,
      Mathematics.configure({
        katexOptions: { throwOnError: false },
        blockOptions: {
          onClick: (node, pos) => editMath(String(node.attrs.latex ?? ""), true, (latex) => editorRef.current?.chain().setNodeSelection(pos).updateBlockMath({ latex }).focus().run()),
        },
        inlineOptions: {
          onClick: (node, pos) => editMath(String(node.attrs.latex ?? ""), false, (latex) => editorRef.current?.chain().setNodeSelection(pos).updateInlineMath({ latex }).focus().run()),
        },
      }),
    ],
    content: ensurePageDoc(pageId) as never,
    editorProps: {
      attributes: { class: "doc-prose", "aria-label": "Page content", spellcheck: "true" },
      handleClick: (_view, _pos, event) => {
        const a = (event.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
        if (a && (event.metaKey || event.ctrlKey)) {
          const target = a.getAttribute("href")?.match(/^base-memory:([0-9a-f]{32}|[0-9a-f]{64})$/);
          if (target) navigate({ kind: "memory", record: target[1] });
          else if (/^https?:|^mailto:/i.test(a.href)) window.open(a.href, "_blank", "noopener,noreferrer");
          return true;
        }
        return false;
      },
      handleKeyDown: (view, event) => {
        if (event.key === "ArrowUp" && view.state.selection.empty && view.state.selection.from <= 1 && onArrowUpAtStart) {
          onArrowUpAtStart();
          return true;
        }
        return false;
      },
    },
    onUpdate: () => {
      dirty.current = true;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY);
    },
    onBlur: flush,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
  });
  editorRef.current = editor;

  // Persist on hide/unload/unmount so nothing typed is lost.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Adopt changes made elsewhere (another pane, restore) when this editor isn't being typed in.
  const storeDoc = useData((s) => s.tables.pages.get(pageId)?.doc ?? null);
  useEffect(() => {
    if (!editor || editor.isDestroyed || !storeDoc || storeDoc === lastSaved.current || editor.isFocused || dirty.current) return;
    lastSaved.current = storeDoc;
    editor.commands.setContent(storeDoc as never, { emitUpdate: false });
  }, [storeDoc, editor]);

  useEffect(() => {
    if (!editor) return;
    // Focus synchronously: TipTap's focus() defers a frame, and keys typed in between would land in the title.
    onReady?.({
      editor,
      focusStart: () => {
        editor.commands.setTextSelection(1);
        editor.view.focus();
      },
      append: (nodes) => {
        editor.commands.insertContentAt(editor.state.doc.content.size, nodes as never);
      },
    });
    // Outline clicks in the inspector scroll to the n-th heading.
    const onScroll = (e: Event) => {
      const { pageId: target, index } = (e as CustomEvent<{ pageId: string; index: number }>).detail;
      if (target !== pageId) return;
      editor.view.dom.querySelectorAll("h1, h2, h3")[index]?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener("base:scroll-heading", onScroll);
    return () => window.removeEventListener("base:scroll-heading", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  return (
    <div className="doc-editor" ref={hostRef}>
      <EditorContent editor={editor} />
      <DragHandle editor={editor} host={hostRef} />
      <FormatMenu editor={editor} />
      <SuggestionPopup />
      <MathDialog />
    </div>
  );
}

function FormatMenu({ editor }: { editor: Editor }) {
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState("");
  const mark = (name: string, run: () => void, Icon: typeof Bold, label: string) => (
    <button
      key={name}
      className="fmt-btn"
      aria-label={label}
      aria-pressed={editor.isActive(name)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <Icon size={14} strokeWidth={2} />
    </button>
  );
  return (
    <BubbleMenu
      editor={editor}
      className="fmt-menu"
      shouldShow={({ editor: ed, state }) =>
        !state.selection.empty && ed.isEditable && !ed.isActive("codeBlock") && !ed.isActive("image") && !(state.selection instanceof NodeSelection)
      }
    >
      {linking ? (
        <form
          className="fmt-link"
          onSubmit={(e) => {
            e.preventDefault();
            const v = href.trim();
            if (v) editor.chain().focus().extendMarkRange("link").setLink({ href: /^[a-z]+:/i.test(v) ? v : `https://${v}` }).run();
            setLinking(false);
          }}
        >
          <input autoFocus value={href} onChange={(e) => setHref(e.target.value)} placeholder="Paste a link…" aria-label="Link URL"
            onKeyDown={(e) => e.key === "Escape" && setLinking(false)} />
        </form>
      ) : (
        <>
          {mark("bold", () => editor.chain().focus().toggleBold().run(), Bold, "Bold")}
          {mark("italic", () => editor.chain().focus().toggleItalic().run(), Italic, "Italic")}
          {mark("strike", () => editor.chain().focus().toggleStrike().run(), Strikethrough, "Strikethrough")}
          {mark("code", () => editor.chain().focus().toggleCode().run(), Code, "Inline code")}
          <span className="fmt-sep" />
          {editor.isActive("link")
            ? mark("link", () => editor.chain().focus().unsetLink().run(), Unlink, "Remove link")
            : mark("link", () => { setHref(""); setLinking(true); }, Link2, "Add link")}
        </>
      )}
    </BubbleMenu>
  );
}
