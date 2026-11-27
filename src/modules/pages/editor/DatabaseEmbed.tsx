import { lazy, Suspense } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Database } from "lucide-react";
import { useData } from "@/data/store";
import { navigate } from "@/state/ui";

// The database UI is its own chunk; pages without an embed never load it.
const DatabaseSurface = lazy(() => import("@/modules/databases/DatabaseSurface").then((m) => ({ default: m.DatabaseSurface })));

/**
 * A live view of a database inside a page. It references the collection and a
 * view; records are shared with every other view of that database.
 */
function DatabaseEmbedView({ node, updateAttributes, selected }: NodeViewProps) {
  const id = node.attrs.collectionId as string;
  const c = useData((s) => s.tables.collections.get(id));
  if (!c || c.deletedAt) {
    return (
      <NodeViewWrapper className="db-embed db-embed-missing" contentEditable={false}>
        <Database size={14} strokeWidth={1.75} /> {c ? `“${c.name}” is in the trash.` : "This database was deleted."}
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper className="db-embed" data-selected={selected || undefined} contentEditable={false}>
      <Suspense fallback={<div className="db-embed-loading faint">Loading {c.name}…</div>}>
        <DatabaseSurface
          c={c}
          embedded
          viewId={(node.attrs.viewId as string) || undefined}
          onViewChange={(viewId) => updateAttributes({ viewId })}
          header={
            <button className="db-embed-title" onClick={() => navigate({ kind: "database", id: c.id })} title="Open database">
              <Database size={14} strokeWidth={1.75} /> {c.name}
            </button>
          }
        />
      </Suspense>
    </NodeViewWrapper>
  );
}

export const DatabaseEmbed = Node.create({
  name: "databaseView",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { collectionId: { default: null }, viewId: { default: null } };
  },
  parseHTML: () => [{ tag: "div[data-database-view]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-database-view": "" })],
  // Everything inside is app UI, not document content.
  addNodeView: () => ReactNodeViewRenderer(DatabaseEmbedView, { stopEvent: ({ event }) => !(event.type === "dragstart" || event.type === "drop") }),
});
