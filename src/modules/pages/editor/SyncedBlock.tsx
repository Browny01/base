import { useEffect, useMemo, useRef } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { RefreshCcw, Unlink } from "lucide-react";
import { saveSyncedBlock, syncedBlockUsage, useData } from "@/data/store";
import type { DocNode } from "@/domain/types";

const SAVE_DELAY = 400;

/**
 * Embedded editor for a synced block. Content lives in the `syncedBlocks`
 * table, so every page showing this block edits the same record.
 */
function SyncedBlockView({ node, editor: outer, getPos, selected }: NodeViewProps) {
  const blockId = node.attrs.blockId as string;
  const record = useData((s) => s.tables.syncedBlocks.get(blockId));
  const pv = useData((s) => s.versions.pages);
  const usage = useMemo(() => syncedBlockUsage(blockId).length, [blockId, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastSaved = useRef<DocNode | null>(record?.doc ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const inner = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder: "Synced content — edits show everywhere this block appears" })],
    content: (record?.doc ?? { type: "doc", content: [{ type: "paragraph" }] }) as never,
    editable: outer.isEditable,
    editorProps: { attributes: { class: "doc-prose synced-prose" } },
    onUpdate: ({ editor }) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const doc = editor.getJSON() as DocNode;
        lastSaved.current = doc;
        saveSyncedBlock(blockId, doc);
      }, SAVE_DELAY);
    },
  });

  useEffect(() => () => clearTimeout(timer.current), []);

  // Show edits made in another instance of the block.
  useEffect(() => {
    if (!inner || inner.isDestroyed || !record?.doc || record.doc === lastSaved.current || inner.isFocused) return;
    lastSaved.current = record.doc;
    inner.commands.setContent(record.doc as never, { emitUpdate: false });
  }, [record?.doc, inner]);

  const unsync = () => {
    const pos = getPos();
    if (typeof pos !== "number" || !record) return;
    // Replace the reference with a private copy of the content.
    outer.chain().focus().insertContentAt({ from: pos, to: pos + node.nodeSize }, (record.doc.content ?? []) as never).run();
  };

  return (
    <NodeViewWrapper className="synced" data-selected={selected || undefined}>
      <div className="synced-bar" contentEditable={false}>
        <RefreshCcw size={12} strokeWidth={2} />
        <span>Synced block{usage > 1 ? ` · in ${usage} pages` : ""}</span>
        <button className="synced-unsync" onClick={unsync} title="Replace with an unsynced copy">
          <Unlink size={12} /> Unsync
        </button>
      </div>
      {record ? <EditorContent editor={inner} /> : <div className="faint synced-missing">This synced block was deleted.</div>}
    </NodeViewWrapper>
  );
}

export const SyncedBlock = Node.create({
  name: "syncedBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { blockId: { default: null } };
  },
  parseHTML: () => [{ tag: "div[data-synced-block]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-synced-block": "" })],
  addNodeView: () => ReactNodeViewRenderer(SyncedBlockView, { stopEvent: ({ event }) => !(event.type === "dragstart" || event.type === "drop") }),
});
