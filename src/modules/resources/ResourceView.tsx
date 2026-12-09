import { useState } from "react";
import { Download, ExternalLink, Library, MoreHorizontal, Star, Trash2, X } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import { patchRecord, softDelete, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import type { Resource } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { ActivityList } from "@/app/shell/ActivityList";
import { LinksPanel } from "../common/entities";
import { openExternal } from "@/data/platform";
import { externalHttpUrl } from "@/domain/linkPreview";
import { InlineText } from "../common/ui6";
import { download, formatBytes, kindLabel, Preview } from "./resourceUi";
import "../common/modules.css";

const LANGS = ["", "text", "typescript", "javascript", "python", "rust", "go", "bash", "sql", "json", "yaml", "css", "html", "markdown", "swift", "java", "c", "cpp"];

export default function ResourceView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const r = useData((s) => s.tables.resources.get(id));
  if (!r || r.deletedAt) {
    return (
      <>
        <PaneHeader title="Resource" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={Library} title="Not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "resources" })}>All resources</Button>}>
            It may have been deleted. Restore it from the trash.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  return <ResourcePage key={id} r={r} scrollKey={scrollKey} />;
}

function ResourcePage({ r, scrollKey }: { r: Resource; scrollKey: string }) {
  const all = useData((s) => s.tables.resources);
  const patch = (p: Partial<Resource>, label = "Edit resource") => patchRecord("resources", r.id, p, label);
  const [tag, setTag] = useState("");
  const collections = [...new Set([...all.values()].filter((x) => !x.deletedAt && x.collection).map((x) => x.collection))].sort();
  const safeUrl = externalHttpUrl(r.url);
  return (
    <>
      <PaneHeader
        actions={
          <>
            {safeUrl && <Button size="sm" onClick={() => openExternal(safeUrl)}><ExternalLink strokeWidth={1.75} /> Open link</Button>}
            {r.kind === "file" && r.attachmentId && <Button size="sm" onClick={() => void download(r)}><Download strokeWidth={1.75} /> Download</Button>}
            <DropdownMenu align="end" trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
              items={[
                { label: r.starred ? "Unstar" : "Star", icon: Star, onSelect: () => patch({ starred: !r.starred }, r.starred ? "Unstar" : "Star") },
                { type: "separator" },
                { label: "Delete", icon: Trash2, danger: true, onSelect: () => (softDelete("resources", [r.id], "Delete resource"), navigate({ kind: "resources" })) },
              ]} />
          </>
        }
      />
      <div className="project-head">
        <InlineText className="project-title" value={r.title} ariaLabel="Title" onSave={(v) => v.trim() && patch({ title: v.trim() }, "Rename")} />
        <div className="project-props faint">
          <span className="chip">{kindLabel(r)}</span>
          {r.size > 0 && <span className="tabular">{formatBytes(r.size)}</span>}
          {r.fileName && r.fileName !== r.title && <span className="truncate">{r.fileName}</span>}
          <span>Added {formatRelativeTime(r.createdAt)}</span>
        </div>
      </div>
      <PaneBody scrollKey={scrollKey}>
        <div className="project-overview">
          <div className="goal-main">
            {r.kind === "file" && <section className="goal-section mod-preview"><Preview r={r} /></section>}
            {r.kind === "link" && (
              <section className="goal-section">
                <div className="goal-section-head"><h3>Link</h3></div>
                <InlineText value={r.url} ariaLabel="URL" placeholder="https://" onSave={(v) => patch({ url: v.trim() }, "Edit link")} />
                <p className="faint mod-hint">Base doesn't fetch the page; nothing is sent anywhere until you open the link.</p>
              </section>
            )}
            {r.kind === "snippet" && (
              <section className="goal-section">
                <div className="goal-section-head">
                  <h3>Code</h3>
                  <select className="input mod-compact" value={r.language} aria-label="Language" onChange={(e) => patch({ language: e.target.value }, "Set language")}>
                    {LANGS.map((l) => <option key={l} value={l}>{l || "Plain"}</option>)}
                  </select>
                  <button className="home-more" onClick={() => void navigator.clipboard?.writeText(r.content)}>Copy</button>
                </div>
                <InlineText multiline rows={14} className="mod-code" value={r.content} ariaLabel="Code" placeholder="Paste code here" onSave={(v) => patch({ content: v }, "Edit snippet")} />
              </section>
            )}
            {r.kind === "note" && (
              <section className="goal-section">
                <InlineText multiline rows={14} className="goal-text mod-note" value={r.content} ariaLabel="Note" placeholder="Research notes, quotes, findings." onSave={(v) => patch({ content: v }, "Edit note")} />
              </section>
            )}
            <section className="goal-section">
              <div className="goal-section-head"><h3>Description</h3></div>
              <InlineText multiline rows={3} value={r.description} ariaLabel="Description" placeholder="What this is and why you kept it." onSave={(v) => patch({ description: v }, "Edit description")} />
            </section>
          </div>
          <aside className="project-side">
            <div className="inspector-label">Collection</div>
            <span className="habit-form-inline">
              <input className="input" list="mod-collections" defaultValue={r.collection} key={r.collection} placeholder="None" aria-label="Collection"
                onBlur={(e) => e.target.value.trim() !== r.collection && patch({ collection: e.target.value.trim() }, "Set collection")}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
              <datalist id="mod-collections">{collections.map((c) => <option key={c} value={c} />)}</datalist>
            </span>
            <div className="inspector-label" style={{ marginTop: "var(--space-5)" }}>Tags</div>
            <div className="mod-chips mod-chips-wrap">
              {r.tags.map((t) => (
                <span key={t} className="chip">#{t}<button className="mod-chip-x" aria-label={`Remove tag ${t}`} onClick={() => patch({ tags: r.tags.filter((x) => x !== t) }, "Remove tag")}><X size={10} /></button></span>
              ))}
              <input className="mod-chip-input" placeholder="+ Tag" aria-label="Add a tag" value={tag} onChange={(e) => setTag(e.target.value.replace(/^#/, ""))}
                onKeyDown={(e) => {
                  const v = tag.trim();
                  if (e.key === "Enter" && v && !r.tags.includes(v)) (patch({ tags: [...r.tags, v] }, "Add tag"), setTag(""));
                }} />
            </div>
            <div style={{ marginTop: "var(--space-5)" }}>
              <LinksPanel self={{ type: "resource", id: r.id }} label="Used in" hint="Link the projects, pages, skills or people this supports." />
            </div>
            {r.kind === "file" && (
              <dl className="mod-meta">
                <dt>Type</dt><dd>{r.mime || "unknown"}</dd>
                <dt>Stored as</dt><dd className="truncate" title={r.attachmentId ?? ""}>{r.attachmentId ? `${r.attachmentId.slice(0, 12)}… (SHA-256)` : "—"}</dd>
              </dl>
            )}
            <div className="inspector-label" style={{ marginTop: "var(--space-5)" }}>Changes</div>
            <ActivityList entityId={r.id} updatedAt={r.updatedAt} />
          </aside>
        </div>
      </PaneBody>
    </>
  );
}
