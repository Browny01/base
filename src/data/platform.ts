import { externalHttpUrl } from "@/domain/linkPreview";
import { isTauri } from "./tauri";

/**
 * Network and OS services that differ between desktop and browser.
 *
 * Network access happens only when the user asks for it (adding a bookmark or a
 * video). On desktop the Rust shell fetches, so any site works. In the browser,
 * cross-origin rules block most sites; callers fall back to editable fields.
 */

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(cmd, args);
}

export interface FetchedText {
  url: string;
  contentType: string;
  body: string;
}

export async function fetchText(url: string): Promise<FetchedText> {
  if (isTauri()) return invoke<FetchedText>("net_fetch_text", { url });
  const res = await fetch(url, { redirect: "follow", credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { url: res.url || url, contentType: res.headers.get("content-type") ?? "", body: (await res.text()).slice(0, 1_000_000) };
}

export async function fetchImage(url: string): Promise<Blob> {
  if (isTauri()) {
    const r = await invoke<{ mime: string; dataBase64: string }>("net_fetch_image", { url });
    const bin = atob(r.dataBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: r.mime });
  }
  const res = await fetch(url, { credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (!blob.type.startsWith("image/")) throw new Error("Not an image");
  return blob;
}

/** Opens an http(s) link in a new window without giving it access to this one. Returns false (and does nothing) for any other scheme. */
export function openExternal(url: string): boolean {
  const safe = externalHttpUrl(url);
  if (!safe) return false;
  window.open(safe, "_blank", "noopener,noreferrer");
  return true;
}

/** OS notification. Desktop: native. Browser: Notification API if permitted. */
export async function notify(title: string, body: string) {
  if (isTauri()) return invoke<void>("os_notify", { title, body }).catch(() => {});
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") await Notification.requestPermission().catch(() => {});
  if (Notification.permission === "granted") new Notification(title, { body, icon: "/base-icon.png" });
}

export const canFetchAnySite = () => isTauri();
