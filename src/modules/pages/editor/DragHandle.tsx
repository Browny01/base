import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { GripVertical, Plus } from "lucide-react";

/**
 * Gutter handle for the hovered top-level block. Drag it to move the block
 * (ProseMirror performs the move); click to select it; + inserts a block below.
 */
export function DragHandle({ editor, host }: { editor: Editor; host: React.RefObject<HTMLDivElement | null> }) {
  const [state, setState] = useState<{ top: number; pos: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onMove = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(".block-handle") || editor.isDestroyed) return;
      let view;
      try {
        view = editor.view; // throws until EditorContent has mounted the view
        void view.dom;
      } catch {
        return;
      }
      const box = view.dom.getBoundingClientRect();
      const hit = view.posAtCoords({ left: box.left + 24, top: e.clientY });
      if (!hit) return setState(null);
      const $pos = view.state.doc.resolve(hit.pos);
      if ($pos.depth === 0) {
        const node = view.state.doc.nodeAt(hit.pos);
        if (!node) return setState(null);
      }
      const start = $pos.depth === 0 ? hit.pos : $pos.before(1);
      const dom = view.nodeDOM(start) as HTMLElement | null;
      if (!dom?.getBoundingClientRect) return setState(null);
      const hostBox = el.getBoundingClientRect();
      const r = dom.getBoundingClientRect();
      const lineH = parseFloat(getComputedStyle(dom).lineHeight) || 24;
      setState({ top: r.top - hostBox.top + Math.min(lineH, r.height) / 2 - 12, pos: start });
    };
    const onLeave = (e: MouseEvent) => {
      if (!el.contains(e.relatedTarget as Node)) setState(null);
    };
    el.addEventListener("mousemove", onMove);
    el.addEventListener("mouseleave", onLeave);
    return () => {
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
    };
  }, [editor, host]);

  if (!state) return null;

  const select = () => {
    const { view } = editor;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, state.pos)));
    view.focus();
  };

  return (
    <div ref={wrap} className="block-handle" style={{ top: state.top }} contentEditable={false}>
      <button
        className="block-handle-btn"
        aria-label="Add block below"
        onClick={() => {
          const node = editor.state.doc.nodeAt(state.pos);
          if (!node) return;
          const at = state.pos + node.nodeSize;
          editor.chain().insertContentAt(at, { type: "paragraph" }).setTextSelection(at + 1).insertContent("/").focus().run();
        }}
      >
        <Plus size={14} strokeWidth={2} />
      </button>
      <button
        className="block-handle-btn"
        aria-label="Drag to move block"
        draggable
        onClick={select}
        onDragStart={(e) => {
          const { view } = editor;
          select();
          const slice = view.state.selection.content();
          view.dragging = { slice, move: true };
          const dom = view.nodeDOM(state.pos) as HTMLElement | null;
          if (dom) e.dataTransfer.setDragImage(dom, 0, 0);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", slice.content.textBetween(0, slice.content.size, "\n"));
        }}
        onDragEnd={() => setState(null)}
      >
        <GripVertical size={14} strokeWidth={2} />
      </button>
    </div>
  );
}
