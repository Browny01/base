import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Code2, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Globe, StickyNote } from "lucide-react";
import { attachmentText, attachmentUrl } from "@/data/store";
import type { Resource } from "@/domain/types";

export function resourceIcon(r: Pick<Resource, "kind" | "mime" | "fileName">): LucideIcon {
  if (r.kind === "link") return Globe;
  if (r.kind === "snippet") return Code2;
  if (r.kind === "note") return StickyNote;
  const m = r.mime;
  if (m.startsWith("image/")) return FileImage;
  if (m.startsWith("video/")) return FileVideo;
  if (m.startsWith("audio/")) return FileAudio;
  if (m === "application/pdf" || m.startsWith("text/") || /\.(md|txt|docx?|rtf|odt)$/i.test(r.fileName)) return FileText;
  if (/csv|spreadsheet|excel/.test(m) || /\.(csv|xlsx?|ods)$/i.test(r.fileName)) return FileSpreadsheet;
  if (/zip|tar|gzip|compressed/.test(m)) return FileArchive;
  return File;
}

export function kindLabel(r: Pick<Resource, "kind" | "mime" | "fileName">): string {
  if (r.kind !== "file") return r.kind === "link" ? "Link" : r.kind === "snippet" ? "Snippet" : "Note";
  if (r.mime.startsWith("image/")) return "Image";
  if (r.mime === "application/pdf") return "PDF";
  if (r.mime.startsWith("video/")) return "Video";
  if (r.mime.startsWith("audio/")) return "Audio";
  const ext = /\.([a-z0-9]+)$/i.exec(r.fileName)?.[1];
  return ext ? ext.toUpperCase() : "File";
}

export const isTextLike = (r: Pick<Resource, "mime" | "fileName">) =>
  r.mime.startsWith("text/") || /json|xml|yaml|javascript|typescript|csv|markdown/.test(r.mime) || /\.(md|txt|csv|json|ya?ml|toml|log|ts|tsx|js|py|rs|go|sh|css|sql)$/i.test(r.fileName);

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** Blob URL for a stored attachment (cached per session). */
export function useAttachmentUrl(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (id) void attachmentUrl(id).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [id]);
  return url;
}

/** Card thumbnail: images render, everything else shows its icon. */
export function Thumb({ r }: { r: Resource }) {
  const isImage = r.kind === "file" && r.mime.startsWith("image/");
  const url = useAttachmentUrl(isImage ? r.attachmentId : null);
  const Icon = resourceIcon(r);
  if (url) return <img className="mod-thumb-img" src={url} alt="" loading="lazy" draggable={false} />;
  if (r.kind === "snippet") return <pre className="mod-thumb-code">{r.content.slice(0, 220)}</pre>;
  if (r.kind === "note") return <div className="mod-thumb-note">{r.content.slice(0, 220)}</div>;
  return <span className="mod-thumb-icon"><Icon size={28} strokeWidth={1.5} /></span>;
}

/** Full preview for the detail page. HTML and scripts are never rendered: text shows as text, PDFs in the browser's viewer. */
export function Preview({ r }: { r: Resource }) {
  const url = useAttachmentUrl(r.kind === "file" ? r.attachmentId : null);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setText(null);
    if (r.kind === "file" && r.attachmentId && isTextLike(r)) void attachmentText(r.attachmentId).then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [r.kind, r.attachmentId, r.mime, r.fileName]); // eslint-disable-line react-hooks/exhaustive-deps
  if (r.kind !== "file") return null;
  if (!r.attachmentId) return <div className="faint mod-links-empty">The file's contents aren't stored on this device.</div>;
  if (r.mime.startsWith("image/")) return url ? <img className="mod-preview-img" src={url} alt={r.title} /> : <div className="mod-preview-loading" />;
  if (r.mime === "application/pdf") return url ? <iframe className="mod-preview-pdf" src={url} title={`Preview of ${r.title}`} /> : <div className="mod-preview-loading" />;
  if (r.mime.startsWith("video/")) return url ? <video className="mod-preview-img" src={url} controls /> : null;
  if (r.mime.startsWith("audio/")) return url ? <audio src={url} controls /> : null;
  if (isTextLike(r)) return text !== null ? <pre className="mod-preview-text">{text}</pre> : <div className="mod-preview-loading" />;
  return <div className="faint mod-links-empty">No preview for this file type. Use Download to open it in another app.</div>;
}

export async function download(r: Resource) {
  if (!r.attachmentId) return;
  const url = await attachmentUrl(r.attachmentId);
  if (!url) return;
  const a = document.createElement("a");
  a.href = url;
  a.download = r.fileName || r.title;
  a.click();
}
