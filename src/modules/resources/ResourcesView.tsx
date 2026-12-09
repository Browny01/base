import { useCallback, useMemo, useRef, useState } from "react";
import { Code2, FolderOpen, Globe, Library, Search, Star, StickyNote, Upload } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState, Segmented } from "@/design/ui";
import { addResourceFiles, createResource, patchRecord, softDelete, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import type { Resource } from "@/domain/types";
import { navigate, openTab } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { openExternal } from "@/data/platform";
import { useNewShortcut } from "../common/ui6";
import { download, formatBytes, kindLabel, resourceIcon, Thumb } from "./resourceUi";
import "../common/modules.css";

type KindFilter = "all" | "file" | "link" | "snippet" | "note" | "starred";
type Layout = "grid" | "list";

export async function uploadFiles(files: File[], collection = "") {
  if (!files.length) return;
  const { added, existing } = await addResourceFiles(files, collection ? { collection } : {});
  toast({
    title: added.length ? `Added ${added.length} file${added.length === 1 ? "" : "s"}` : "Already in your library",
    description: existing.length ? `${existing.length} identical file${existing.length === 1 ? " was" : "s were"} already stored, so ${existing.length === 1 ? "it wasn't" : "they weren't"} copied again.` : undefined,
    tone: added.length ? "success" : undefined,
    action: existing.length === 1 && !added.length ? { label: "Open", run: () => navigate({ kind: "resource", id: existing[0]!.id }) } : undefined,
  });
}

export default function ResourcesView({ collection, scrollKey }: { collection?: string; scrollKey: string }) {
  const resources = useData((s) => s.tables.resources);
  const rv = useData((s) => s.versions.resources);
  const [kind, setKind] = useState<KindFilter>("all");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [layout, setLayout] = useState<Layout>("grid");
  const [drag, setDrag] = useState(false);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { focused } = usePane();
  useNewShortcut(focused, useCallback(() => setLinkDraft(""), []));

  const live = useMemo(() => [...resources.values()].filter((r) => !r.deletedAt), [resources, rv]); // eslint-disable-line react-hooks/exhaustive-deps
  const collections = useMemo(() => [...new Set(live.map((r) => r.collection).filter(Boolean))].sort(), [live]);
  const tags = useMemo(() => [...new Set(live.flatMap((r) => r.tags))].sort(), [live]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return live
      .filter((r) => (!collection || r.collection === collection) && (kind === "all" || (kind === "starred" ? r.starred : r.kind === kind)) && (!tag || r.tags.includes(tag)) &&
        (!needle || `${r.title} ${r.description} ${r.url} ${r.fileName} ${r.tags.join(" ")} ${r.kind === "file" ? "" : r.content.slice(0, 2000)}`.toLowerCase().includes(needle)))
      .sort((a, b) => Number(b.starred) - Number(a.starred) || b.createdAt - a.createdAt);
  }, [live, collection, kind, tag, q]);

  const newSnippet = (k: "snippet" | "note") => {
    const r = createResource({ kind: k, title: k === "snippet" ? "Untitled snippet" : "Untitled note", collection: collection ?? "" });
    navigate({ kind: "resource", id: r.id });
  };
  const addLink = (url: string) => {
    const u = url.trim();
    if (!u) return;
    const href = /^[a-z]+:\/\//i.test(u) ? u : `https://${u}`;
    try {
      const parsed = new URL(href);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("protocol");
    } catch {
      return toast({ title: "That doesn't look like a web address", tone: "danger" });
    }
    createResource({ kind: "link", url: href, collection: collection ?? "" });
    setLinkDraft(null);
  };

  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => newSnippet("snippet")}><Code2 strokeWidth={1.75} /> Snippet</Button>
            <Button size="sm" variant="ghost" onClick={() => newSnippet("note")}><StickyNote strokeWidth={1.75} /> Note</Button>
            <Button size="sm" variant="ghost" onClick={() => setLinkDraft("")}><Globe strokeWidth={1.75} /> Link</Button>
            <Button size="sm" onClick={() => fileRef.current?.click()}><Upload strokeWidth={1.75} /> Upload</Button>
            <input ref={fileRef} type="file" multiple hidden aria-label="Upload files" onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void uploadFiles(files, collection);
            }} />
          </>
        }
      />
      <div className="view-toolbar mod-res-toolbar">
        <Segmented<KindFilter> label="Kind" value={kind} onChange={setKind} options={[
          { value: "all", label: "All" }, { value: "file", label: "Files" }, { value: "link", label: "Links" }, { value: "snippet", label: "Snippets" }, { value: "note", label: "Notes" }, { value: "starred", label: "Starred" },
        ]} />
        <DropdownMenu trigger={<button className="prop-btn"><FolderOpen size={13} /> {collection || "All collections"}</button>}
          items={[{ label: "All collections", checked: !collection, onSelect: () => navigate({ kind: "resources" }) }, ...collections.map((c) => ({ label: c, checked: c === collection, onSelect: () => navigate({ kind: "resources", collection: c }) }))]} />
        {tags.length > 0 && (
          <DropdownMenu trigger={<button className="prop-btn">{tag ? `#${tag}` : "Any tag"}</button>}
            items={[{ label: "Any tag", checked: !tag, onSelect: () => setTag(null) }, ...tags.map((t) => ({ label: `#${t}`, checked: t === tag, onSelect: () => setTag(t) }))]} />
        )}
        <span className="mod-search"><Search size={13} strokeWidth={1.75} /><input placeholder="Search" aria-label="Search resources" value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <span className="view-count tabular">{list.length}</span>
        <Segmented<Layout> label="Layout" value={layout} onChange={setLayout} options={[{ value: "grid", label: "Grid" }, { value: "list", label: "List" }]} />
      </div>
      {linkDraft !== null && (
        <div className="composer">
          <Globe size={15} strokeWidth={1.75} className="faint" />
          <input autoFocus className="composer-input" placeholder="Paste a link, e.g. https://example.com/article" aria-label="New link URL" value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addLink(linkDraft);
              if (e.key === "Escape") setLinkDraft(null);
            }}
            onBlur={() => !linkDraft.trim() && setLinkDraft(null)} />
        </div>
      )}
      <PaneBody scrollKey={scrollKey}>
        <div
          className="mod-dropzone"
          data-active={drag || undefined}
          onDragOver={(e) => {
            if (![...e.dataTransfer.types].includes("Files")) return;
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const files = [...e.dataTransfer.files];
            if (files.length) void uploadFiles(files, collection);
            else {
              const url = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
              if (url) addLink(url.split("\n")[0]!);
            }
          }}
        >
          {drag && <div className="mod-drop-hint">Drop files to add them{collection ? ` to ${collection}` : ""}</div>}
          {!list.length ? (
            <EmptyState icon={Library} title={q || tag || kind !== "all" ? "No matches" : collection ? `Nothing in ${collection} yet` : "Your resource library"}
              actions={!q && !tag && <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload strokeWidth={1.75} /> Upload files</Button>}>
              Drop files here: PDFs, images, documents. Add links, code snippets and research notes. Identical files are stored once, even across pages.
            </EmptyState>
          ) : layout === "grid" ? (
            <div className="mod-res-grid" role="list" aria-label="Resources">
              {list.map((r) => (
                <ContextMenu key={r.id} items={menu(r)}>
                  <button role="listitem" className="mod-res-card" onClick={(e) => navigate({ kind: "resource", id: r.id }, { newTab: e.metaKey || e.ctrlKey })}>
                    <div className="mod-res-thumb"><Thumb r={r} /></div>
                    <div className="mod-res-meta">
                      <div className="mod-res-title truncate">{r.starred && <Star size={11} fill="currentColor" className="mod-star" />} {r.title}</div>
                      <div className="faint mod-res-sub truncate">{kindLabel(r)}{r.size ? ` · ${formatBytes(r.size)}` : ""}{r.kind === "link" ? ` · ${hostOf(r.url)}` : ""}{r.collection ? ` · ${r.collection}` : ""}</div>
                    </div>
                  </button>
                </ContextMenu>
              ))}
            </div>
          ) : (
            <div className="mod-table" role="table" aria-label="Resources" data-kind="resources">
              {list.map((r) => {
                const Icon = resourceIcon(r);
                return (
                  <ContextMenu key={r.id} items={menu(r)}>
                    <div role="row" className="mod-row" onClick={(e) => navigate({ kind: "resource", id: r.id }, { newTab: e.metaKey || e.ctrlKey })}>
                      <span className="mod-name"><Icon size={14} strokeWidth={1.75} className="faint" /><span className="truncate">{r.title}</span>{r.starred && <Star size={11} fill="currentColor" className="mod-star" />}</span>
                      <span className="faint">{kindLabel(r)}</span>
                      <span className="faint truncate">{r.collection || "—"}</span>
                      <span className="mod-chips">{r.tags.slice(0, 3).map((t) => <span key={t} className="chip">#{t}</span>)}</span>
                      <span className="faint tabular">{formatRelativeTime(r.createdAt)}</span>
                    </div>
                  </ContextMenu>
                );
              })}
            </div>
          )}
        </div>
      </PaneBody>
    </>
  );
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

function menu(r: Resource) {
  return [
    { label: "Open in new tab", onSelect: () => openTab({ kind: "resource", id: r.id }) },
    ...(r.kind === "link" ? [{ label: "Open link", onSelect: () => openExternal(r.url) }] : []),
    ...(r.kind === "file" && r.attachmentId ? [{ label: "Download", onSelect: () => void download(r) }] : []),
    { label: r.starred ? "Unstar" : "Star", icon: Star, onSelect: () => patchRecord("resources", r.id, { starred: !r.starred }, r.starred ? "Unstar" : "Star") },
    { type: "separator" as const },
    { label: "Delete", danger: true, onSelect: () => (softDelete("resources", [r.id], "Delete resource"), toast({ title: `Deleted “${r.title}”`, description: "Restore it from the trash." })) },
  ];
}
