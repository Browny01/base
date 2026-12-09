/**
 * Link metadata parsing for bookmarks. Pure string processing (no DOM), so the
 * same code runs in tests, the browser and on HTML fetched by the desktop shell.
 */
export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  siteName: string;
  image: string | null;
  favicon: string | null;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/\s+/g, " ")
    .trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1]!.toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  }
  return out;
}

function absolute(href: string | undefined, base: string): string | null {
  if (!href) return null;
  try {
    const u = new URL(decode(href), base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function parseLinkPreview(html: string, url: string): LinkPreview {
  const head = html.slice(0, 300_000);
  const meta: Record<string, string> = {};
  let favicon: string | null = null;
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (key && a.content !== undefined && !(key in meta)) meta[key] = a.content;
  }
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const rel = (a.rel || "").toLowerCase();
    if (!favicon && /(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/.test(rel)) favicon = absolute(a.href, url);
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const pick = (...keys: string[]) => keys.map((k) => meta[k]).find((v) => v && v.trim());
  return {
    url,
    title: decode(pick("og:title", "twitter:title") ?? titleTag ?? "") || hostOf(url),
    description: decode(pick("og:description", "twitter:description", "description") ?? "").slice(0, 300),
    siteName: decode(pick("og:site_name", "application-name") ?? "") || hostOf(url),
    image: absolute(pick("og:image", "og:image:url", "twitter:image", "twitter:image:src"), url),
    favicon: favicon ?? absolute("/favicon.ico", url),
  };
}

/** Returns the video id for youtube.com / youtu.be / shorts / embed URLs. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return /^[\w-]{11}$/.test(u.pathname.slice(1)) ? u.pathname.slice(1) : null;
    if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
      const v = u.searchParams.get("v");
      if (v && /^[\w-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      return m ? m[1]! : null;
    }
  } catch {
    /* not a URL */
  }
  return null;
}

/** `t=1m30s`, `t=90`, `start=90` → seconds. */
export function youtubeStart(url: string): number {
  try {
    const u = new URL(url);
    const t = u.searchParams.get("t") ?? u.searchParams.get("start");
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Number(t);
    const m = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
  } catch {
    return 0;
  }
}

/**
 * The normalised URL if `url` is an absolute http(s) address, else null. Every place that
 * opens a stored or typed link outside the app goes through this (`javascript:`, `data:`,
 * `file:` and friends must never reach `window.open`).
 */
export function externalHttpUrl(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export const isHttpUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s.trim());
