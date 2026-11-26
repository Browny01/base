import { useEffect, useRef, useState } from "react";
import { Extension, Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { ExternalLink, Globe, Link2, Play, RefreshCw } from "lucide-react";
import { attachmentUrl } from "@/data/store";
import { canFetchAnySite } from "@/data/platform";
import { hostOf, isHttpUrl, youtubeId, youtubeStart } from "@/domain/linkPreview";
import { fallbackTitle, loadBookmark, loadYoutube } from "./embedFetch";

function useAttachment(src: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (src?.startsWith("attachment:")) void attachmentUrl(src.slice(11)).then(setUrl);
    else setUrl(null);
  }, [src]);
  return url;
}

const openExternal = (url: string) => window.open(url, "_blank", "noopener,noreferrer");

// ---------------------------------------------------------------------------
// Bookmark

function BookmarkView({ node, updateAttributes, selected, editor, getPos }: NodeViewProps) {
  const a = node.attrs as { url: string; title: string; description: string; siteName: string; image: string | null; favicon: string | null; status: string };
  const image = useAttachment(a.image);
  const favicon = useAttachment(a.favicon);
  const [draft, setDraft] = useState("");
  const loading = useRef(false);

  const load = async (url: string) => {
    if (loading.current) return;
    loading.current = true;
    updateAttributes({ url, status: "loading" });
    try {
      const b = await loadBookmark(url);
      updateAttributes({ ...b, status: "ready" });
    } catch {
      updateAttributes({ url, title: a.title || fallbackTitle(url), siteName: hostOf(url), status: "error" });
    } finally {
      loading.current = false;
    }
  };

  useEffect(() => {
    if (a.url && a.status === "loading") void load(a.url);
    // Only when first mounted with a pending fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!a.url) {
    return (
      <NodeViewWrapper className="bookmark bookmark-empty" data-selected={selected || undefined}>
        <Link2 size={15} strokeWidth={1.75} />
        <input
          autoFocus
          className="bookmark-url-input"
          placeholder="Paste a link to create a bookmark…"
          value={draft}
          aria-label="Bookmark URL"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const v = draft.trim();
              const url = /^[a-z]+:\/\//i.test(v) ? v : `https://${v}`;
              if (!isHttpUrl(url)) return;
              const pos = getPos();
              if (youtubeId(url) && typeof pos === "number") {
                editor.chain().focus().insertContentAt({ from: pos, to: pos + node.nodeSize }, embedFor(url)).run();
                return;
              }
              void load(url);
            } else if (e.key === "Escape" || (e.key === "Backspace" && !draft)) {
              e.preventDefault();
              const pos = getPos();
              if (typeof pos === "number") editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
            }
          }}
        />
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper className="bookmark" data-selected={selected || undefined} data-status={a.status} data-drag-handle="">
      <div className="bookmark-body">
        <input
          className="bookmark-title"
          value={a.title}
          placeholder={hostOf(a.url)}
          aria-label="Bookmark title"
          onChange={(e) => updateAttributes({ title: e.target.value })}
        />
        <textarea
          className="bookmark-desc"
          value={a.description}
          rows={2}
          placeholder={a.status === "loading" ? "Loading preview…" : "Add a description"}
          aria-label="Bookmark description"
          onChange={(e) => updateAttributes({ description: e.target.value })}
        />
        <button className="bookmark-site" onClick={() => openExternal(a.url)} title={a.url}>
          {favicon ? <img src={favicon} alt="" width={14} height={14} /> : <Globe size={13} strokeWidth={1.75} />}
          <span className="truncate">{a.url}</span>
        </button>
        {a.status === "error" && (
          <div className="bookmark-note">
            {canFetchAnySite() ? "Couldn't load a preview for this site." : "Previews need the desktop app for most sites. Edit the title and description here."}
          </div>
        )}
      </div>
      {image ? <img className="bookmark-thumb" src={image} alt="" draggable={false} /> : a.status === "loading" ? <div className="bookmark-thumb bookmark-thumb-loading" /> : null}
      <div className="embed-actions" contentEditable={false}>
        <button className="icon-btn icon-btn-sm" aria-label="Open link" title="Open link" onClick={() => openExternal(a.url)}><ExternalLink size={13} /></button>
        <button className="icon-btn icon-btn-sm" aria-label="Refresh preview" title="Refresh preview" onClick={() => void load(a.url)}><RefreshCw size={13} /></button>
        <button
          className="icon-btn icon-btn-sm"
          aria-label="Turn into link"
          title="Turn into link"
          onClick={() => {
            const pos = getPos();
            if (typeof pos !== "number") return;
            editor.chain().focus().insertContentAt({ from: pos, to: pos + node.nodeSize }, {
              type: "paragraph",
              content: [{ type: "text", text: a.title || a.url, marks: [{ type: "link", attrs: { href: a.url } }] }],
            }).run();
          }}
        >
          <Link2 size={13} />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const Bookmark = Node.create({
  name: "bookmark",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      url: { default: "" },
      title: { default: "" },
      description: { default: "" },
      siteName: { default: "" },
      image: { default: null },
      favicon: { default: null },
      status: { default: "ready" },
    };
  },
  parseHTML: () => [{ tag: "div[data-bookmark]" }],
  renderHTML: ({ HTMLAttributes, node }) => ["div", mergeAttributes(HTMLAttributes, { "data-bookmark": "" }), ["a", { href: node.attrs.url }, node.attrs.title || node.attrs.url]],
  renderText: ({ node }) => `${node.attrs.title} ${node.attrs.url}`,
  addNodeView: () => ReactNodeViewRenderer(BookmarkView),
});

// ---------------------------------------------------------------------------
// YouTube (click-to-load: nothing is requested from YouTube until you press play)

function YoutubeView({ node, updateAttributes, selected }: NodeViewProps) {
  const { videoId, start, title, thumb, url } = node.attrs as { videoId: string; start: number; title: string; thumb: string | null; url: string };
  const thumbUrl = useAttachment(thumb);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (title || thumb) return;
    void loadYoutube(videoId, url).then((r) => updateAttributes({ title: r.title, thumb: r.thumb }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);
  return (
    <NodeViewWrapper className="video" data-selected={selected || undefined} data-drag-handle="">
      <div className="video-frame">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0${start ? `&start=${start}` : ""}`}
            title={title || "YouTube video"}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button className="video-facade" onClick={() => setPlaying(true)} aria-label={`Play ${title || "video"}`}>
            {thumbUrl && <img src={thumbUrl} alt="" draggable={false} />}
            <span className="video-play"><Play size={22} fill="currentColor" strokeWidth={0} /></span>
          </button>
        )}
      </div>
      <input
        className="video-caption"
        value={title}
        placeholder="Add a caption"
        aria-label="Video caption"
        onChange={(e) => updateAttributes({ title: e.target.value })}
      />
    </NodeViewWrapper>
  );
}

export const Youtube = Node.create({
  name: "youtube",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { videoId: { default: "" }, start: { default: 0 }, title: { default: "" }, thumb: { default: null }, url: { default: "" } };
  },
  parseHTML: () => [{ tag: "div[data-youtube]" }],
  renderHTML: ({ HTMLAttributes, node }) => ["div", mergeAttributes(HTMLAttributes, { "data-youtube": "" }), ["a", { href: node.attrs.url }, node.attrs.title || node.attrs.url]],
  renderText: ({ node }) => `${node.attrs.title} ${node.attrs.url}`,
  addNodeView: () => ReactNodeViewRenderer(YoutubeView),
});

export function embedFor(url: string) {
  const id = youtubeId(url);
  if (id) return { type: "youtube", attrs: { videoId: id, start: youtubeStart(url), url } };
  return { type: "bookmark", attrs: { url, status: "loading", title: "", siteName: hostOf(url) } };
}

/**
 * Pasting a bare URL into an empty line creates a bookmark (or a video for
 * YouTube). Pasting into text keeps a normal link.
 */
export const PasteEmbeds = Extension.create({
  name: "pasteEmbeds",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey("paste-embeds"),
        props: {
          handlePaste: (view, event) => {
            const text = event.clipboardData?.getData("text/plain")?.trim() ?? "";
            if (!isHttpUrl(text) || event.clipboardData?.files.length) return false;
            const { $from, empty } = view.state.selection;
            if (!empty || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0 || $from.depth > 1) return false;
            const from = $from.before();
            editor.chain().insertContentAt({ from, to: from + $from.parent.nodeSize }, [embedFor(text), { type: "paragraph" }]).run();
            return true;
          },
        },
      }),
    ];
  },
});
