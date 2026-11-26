import { fetchImage, fetchText } from "@/data/platform";
import { saveAttachment } from "@/data/store";
import { hostOf, parseLinkPreview } from "@/domain/linkPreview";

export interface BookmarkAttrs {
  url: string;
  title: string;
  description: string;
  siteName: string;
  image: string | null;
  favicon: string | null;
}

/** Fetches an image and stores it as an attachment; null on any failure. */
async function storeImage(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    return "attachment:" + (await saveAttachment(await fetchImage(url)));
  } catch {
    return null;
  }
}

/** Title, description, site name, thumbnail and favicon for a URL. Images are stored locally. */
export async function loadBookmark(url: string): Promise<BookmarkAttrs> {
  const res = await fetchText(url);
  const p = parseLinkPreview(res.body, res.url || url);
  const [image, favicon] = await Promise.all([storeImage(p.image), storeImage(p.favicon)]);
  return { url, title: p.title, description: p.description, siteName: p.siteName, image, favicon };
}

export async function loadYoutube(videoId: string, url: string): Promise<{ title: string; thumb: string | null }> {
  const [title, thumb] = await Promise.all([
    fetchText(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`)
      .then((r) => String((JSON.parse(r.body) as { title?: string }).title ?? ""))
      .catch(() => ""),
    storeImage(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
  ]);
  return { title, thumb };
}

export const fallbackTitle = (url: string) => hostOf(url);
