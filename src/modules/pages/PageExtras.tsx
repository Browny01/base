import { useCallback, useEffect, useMemo, useState } from "react";
import { History, X } from "lucide-react";
import { Button, Dialog } from "@/design/ui";
import { listPageVersions, restorePageVersion, setAliases, useData } from "@/data/store";
import { buildGraph } from "@/domain/graph";
import { docToText, wordCount } from "@/domain/doc";
import { formatRelativeTime } from "@/domain/dates";
import type { PageVersion } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { ForceGraph } from "@/modules/graph/ForceGraph";

/** Alternative names; `[[` links and unlinked mentions match them too. */
export function AliasesEditor({ pageId }: { pageId: string }) {
  const aliases = useData((s) => s.tables.pages.get(pageId)?.aliases) ?? [];
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!draft.trim()) return;
    setAliases(pageId, [...aliases, draft]);
    setDraft("");
  };
  return (
    <div className="aliases">
      {aliases.map((a) => (
        <span key={a} className="tag-chip">
          <span className="tag-chip-name">{a}</span>
          <button className="tag-chip-x" aria-label={`Remove alias ${a}`} onClick={() => setAliases(pageId, aliases.filter((x) => x !== a))}>
            <X size={11} strokeWidth={2.25} />
          </button>
        </span>
      ))}
      <input
        className="alias-input"
        placeholder={aliases.length ? "Add…" : "Add an alias…"}
        value={draft}
        aria-label="Add alias"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        onBlur={add}
      />
    </div>
  );
}

export function LocalGraph({ pageId }: { pageId: string }) {
  const pages = useData((s) => s.tables.pages);
  const relations = useData((s) => s.tables.relations);
  const rv = useData((s) => s.versions.relations);
  const pv = useData((s) => s.versions.pages);
  const g = useMemo(() => buildGraph(pages.values(), relations.values(), { focus: pageId, depth: 2 }), [pageId, rv, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = useCallback((id: string, newTab: boolean) => navigate({ kind: "page", id }, { newTab }), []);
  if (g.nodes.length < 2) return <div className="faint" style={{ fontSize: "var(--text-xs)" }}>Link this page to others to see its neighbourhood.</div>;
  return (
    <div className="local-graph">
      <ForceGraph nodes={g.nodes} links={g.links} focusId={pageId} onOpen={open} compact />
    </div>
  );
}

/** Snapshots taken every ~10 minutes of editing. Restoring snapshots the current state first. */
export function VersionHistoryDialog({ pageId, open, onOpenChange }: { pageId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [versions, setVersions] = useState<PageVersion[] | null>(null);
  const [sel, setSel] = useState<PageVersion | null>(null);
  useEffect(() => {
    if (!open) return;
    void listPageVersions(pageId).then((v) => {
      setVersions(v);
      setSel(v[0] ?? null);
    });
  }, [open, pageId]);
  const text = sel ? docToText(sel.doc) : "";
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Version history"
      className="versions-dialog"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
          <Button
            variant="primary"
            disabled={!sel}
            onClick={() => {
              if (!sel) return;
              restorePageVersion(sel);
              onOpenChange(false);
              toast({ title: "Version restored", description: "The previous state was saved to history first.", tone: "success" });
            }}
          >
            Restore this version
          </Button>
        </>
      }
    >
      <div className="versions">
        <ol className="versions-list">
          {versions?.length === 0 && <li className="faint" style={{ padding: 12, fontSize: "var(--text-xs)" }}>No earlier versions yet. Base saves one every 10 minutes while you edit.</li>}
          {versions?.map((v) => (
            <li key={v.id}>
              <button className="versions-item" aria-pressed={sel?.id === v.id} onClick={() => setSel(v)}>
                <History size={13} strokeWidth={1.75} />
                <span className="grow">
                  <span className="versions-when">{new Date(v.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
                  <span className="faint versions-rel">{formatRelativeTime(v.at)} · {wordCount(docToText(v.doc))} words</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="versions-preview selectable">
          {sel ? (
            <>
              <h3>{sel.title || "Untitled"}</h3>
              <pre>{text || "Empty page"}</pre>
            </>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
