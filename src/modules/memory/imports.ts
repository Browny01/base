import PostalMime from "postal-mime";
import { parseCsv } from "@/domain/database";
import { parseIcs } from "@/domain/ics";
import { normalizeMemoryChats } from "@/domain/memoryImport";
import { readArchive } from "@/modules/connectivity/portability";

export const sources = {
  chatgpt: "ChatGPT", claude: "Claude", mail: "Apple Mail / Gmail / Outlook",
  imessage: "iMessage", whatsapp: "WhatsApp", tiktok: "TikTok", youtube: "YouTube",
  instagram: "Instagram", x: "X", linkedin: "LinkedIn", pinterest: "Pinterest",
  notes: "Notes", calendar: "Calendar", files: "Files and bookmarks", clip: "Web clip",
  approved: "Approved memories",
} as const;
export type Source = keyof typeof sources;
export interface ImportRow {
  source: Source;
  account: string;
  thread: string;
  externalId: string;
  title: string;
  author: string;
  body: string;
  sentAt: number | null;
  position: number;
  url?: string;
  attachmentNames?: string[];
  files?: { name: string; mime: string; data: string }[];
}
export interface Preview { rows: ImportRow[]; warnings: string[]; skipped: number }
type FilePart = { path: string; bytes: Uint8Array };
type Entry = Record<string, unknown>;

const MB = 1024 * 1024;
const MAX_INPUT = 100 * MB;
const MAX_ATTACHMENT = 5_000_000;
const decode = new TextDecoder();
const asObject = (value: unknown): Entry | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Entry : undefined;
const pick = (...values: unknown[]) => values.find((value) => typeof value === "string" && value.trim()) as string | undefined;
const date = (value: unknown) => {
  const num = typeof value === "number" ? (Math.abs(value) < 1e11 ? value * 1000 : value) : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(num) && Math.abs(num) <= 8.64e15 ? Math.trunc(num) : null;
};
const baseName = (path: string) => path.split("/").at(-1) ?? path;
const titleFor = (path: string) => baseName(path).replace(/\.[^.]+$/, "").replace(/[_-]/g, " ");
const limit = (text: string, bytes: number) => {
  if (text.length * 3 <= bytes) return text;
  const encoded = new TextEncoder().encode(text);
  return encoded.length > bytes ? decode.decode(encoded.subarray(0, bytes - 4)) : text;
};
const urlOf = (value: unknown) => {
  if (typeof value !== "string" || value.length > 4000) return undefined;
  try {
    const url = new URL(value.trim());
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Content can be searchable with no source URL. */ }
  return undefined;
};

async function hash(text: string | Uint8Array) {
  const bytes = typeof text === "string" ? new TextEncoder().encode(text) : text;
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function encode(bytes: Uint8Array) {
  let output = "";
  for (let i = 0; i < bytes.length; i += 24_000) output += String.fromCharCode(...bytes.subarray(i, i + 24_000));
  return btoa(output);
}

function htmlText(html: string) {
  const template = document.createElement("template");
  // Template content stays inert. Preserve boundaries between text blocks.
  template.innerHTML = html.replace(/<\/(?:div|p|tr|li|h[1-6])>|<br\s*\/?>/gi, "$&\n");
  template.content.querySelectorAll("script,style,template,noscript").forEach((node) => node.remove());
  return template.content.textContent?.replace(/[ \t]+\n/g, "\n").trim() ?? "";
}

export function splitMailbox(bytes: Uint8Array) {
  const offsets: { start: number; end: number }[] = [];
  let start = 0;
  let body = -1;
  for (let cursor = 0; cursor <= bytes.length; cursor++) {
    if (cursor !== bytes.length && bytes[cursor] !== 10) continue;
    if (bytes[start] === 70 && bytes[start + 1] === 114 && bytes[start + 2] === 111 && bytes[start + 3] === 109 && bytes[start + 4] === 32) {
      // A real envelope begins with From, sender, and a ctime-style date.
      const line = decode.decode(bytes.subarray(start, cursor));
      if (/^From \S+\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\w{3}\s+\d{1,2}\s+\d\d:\d\d(?::\d\d)?\s/.test(line)) {
        if (body >= 0) offsets.push({ start: body, end: start });
        body = cursor + 1;
      }
    }
    start = cursor + 1;
  }
  if (body >= 0) offsets.push({ start: body, end: bytes.length });
  return offsets.length ? offsets.map((item) => bytes.subarray(item.start, item.end)) : [bytes];
}

async function mail(file: FilePart, account: string, preview: Preview) {
  for (const [position, raw] of splitMailbox(file.bytes).entries()) {
    try {
      const message = await PostalMime.parse(new Uint8Array(raw), { attachmentEncoding: "arraybuffer", maxNestingDepth: 30 });
      const title = message.subject || "No subject";
      const author = message.from?.name || message.from?.address || "";
      const body = message.text?.trim() || (message.html ? htmlText(message.html) : "");
      if ((!body && !message.attachments.length) || (!message.from && !message.subject)) { preview.skipped++; continue; }
      const externalId = message.messageId || await hash(raw);
      const references = message.references?.match(/<[^>]+>/g);
      const thread = references?.[0] || message.inReplyTo || externalId;
      const attachmentNames: string[] = [];
      const files: NonNullable<ImportRow["files"]> = [];
      for (const attachment of message.attachments.slice(0, 32)) {
        const name = limit(attachment.filename || "Attachment", 500);
        attachmentNames.push(name);
        const data = attachment.content;
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : typeof data === "string" ? new TextEncoder().encode(data) : data;
        if (bytes.byteLength > MAX_ATTACHMENT || files.reduce((n, f) => n + f.data.length, 0) + bytes.byteLength * 1.34 > 10_000_000) continue;
        files.push({ name, mime: attachment.mimeType, data: encode(bytes) });
      }
      if (message.attachments.length > files.length) preview.warnings.push("Some mail attachments exceeded the per-file or per-message import limit.");
      preview.rows.push({ source: "mail", account, thread, externalId, title, author, body, position, sentAt: date(message.date), attachmentNames, files });
    } catch { preview.skipped++; }
  }
}

export function whatsappMessages(input: string) {
  const output: { author: string; text: string; date: string }[] = [];
  const pattern = /^\[?(\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}[, ]+\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\]?(?:\s+[-–])?\s+([^:]+):\s?(.*)$/i;
  for (const line of input.replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, "").split(/\r?\n/)) {
    const message = line.match(pattern);
    if (message) output.push({ author: message[2]!, text: message[3]!, date: message[1]! });
    else if (output.length) {
      // A timestamped system notice is not part of the preceding person's message.
      if (/^\[?\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}.*\d:\d/.test(line)) continue;
      output.at(-1)!.text += "\n" + line;
    }
  }
  return output;
}

function whatsappDate(text: string, dayFirst: boolean) {
  const match = text.match(/^(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})[, ]+\s*(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?$/i);
  if (!match) return null;
  const [a, b, c, h, min, sec] = match.slice(1, 7).map(Number);
  const iso = match[1]!.length === 4;
  const year = iso ? a! : c! < 100 ? c! + 2000 : c!;
  const month = iso || dayFirst ? b! : a!;
  const day = iso ? c! : dayFirst ? a! : b!;
  const clock = match[7] ? (h! % 12) + (match[7].toUpperCase() === "PM" ? 12 : 0) : h!;
  const time = new Date(year, month - 1, day, clock, min, sec || 0);
  return time.getMonth() === month - 1 && time.getDate() === day ? time.getTime() : null;
}

const socialSources = new Set<Source>(["tiktok", "youtube", "instagram", "x", "linkedin", "pinterest"]);
const socialFile = /(?:tweets?|posts?|like(?:d|s)?|favorites?|favourites?|bookmarks?|saved|playlist|pins?|boards?|reactions?|shares?|comments?|activity)/i;
const privateFile = /(?:^|[^a-z])(?:direct.?messages|settings|password|security|contacts|inferred|login|ads?|followers?|following|shopping|profile|cookies?)(?:[^a-z]|$)/i;

function parseSocialJson(text: string) {
  // X uses a JavaScript assignment wrapper; parse its JSON payload without evaluating code.
  const raw = text.replace(/^\s*window\.YTD\.[\w.]+\s*=\s*/, "").replace(/;\s*$/, "");
  return JSON.parse(raw) as unknown;
}

function socialCandidates(value: unknown, active = false, depth = 0): Entry[] {
  if (depth > 15) return [];
  if (Array.isArray(value)) return value.flatMap((item) => socialCandidates(item, active, depth + 1));
  const item = asObject(value);
  if (!item) return [];
  const wrapped = asObject(item.tweet) ?? asObject(item.like) ?? asObject(item.pin) ?? item;
  const direct = normalizeFields(wrapped);
  if (active && (direct.url || direct.body)) return [wrapped];
  const directUrls = Array.isArray(item.string_list_data) ? item.string_list_data.flatMap((value) => {
    const entry = asObject(value);
    return entry ? [{ ...entry, title: item.title, ...Object.fromEntries(Object.entries(entry)) }] : [];
  }) : [];
  if (active && directUrls.length) return directUrls;
  return Object.entries(item).filter(([key]) => !privateFile.test(key))
    .flatMap(([key, child]) => socialCandidates(child, active || socialFile.test(key), depth + 1));
}

function normalizeFields(item: Entry) {
  const normalized = Object.fromEntries(Object.entries(item).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ""), value]));
  const get = (...keys: string[]) => pick(...keys.map((key) => normalized[key]));
  const videoId = get("videoid");
  const xId = get("tweetid", "idstr");
  const url = urlOf(get("expandedurl", "posturl", "videolink", "videourl", "link", "url", "href", "sharedurl", "pinurl", "videowatchurl", "pinlink")) ??
    urlOf(videoId ? "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId) : xId ? "https://x.com/i/status/" + encodeURIComponent(xId) : undefined);
  return {
    url, title: get("title", "name", "videotitle", "pintitle", "boardname", "subject"),
    author: get("author", "creator", "username", "channel", "channelname", "sender", "from"),
    body: get("fulltext", "text", "description", "caption", "content", "comment", "commentary", "sharecommentary") ?? "",
    id: get("externalid", "tweetid", "idstr", "id", "videoid", "pinid"),
    stamp: date(normalized.timestamp ?? normalized.createdat ?? normalized.date ?? normalized.saveddate ?? normalized.playlistvideocreationtimestamp ?? normalized.timeadded ?? normalized.time),
  };
}

function mediaType(file: string) {
  if (/\.pdf$/i.test(file)) return "application/pdf";
  if (/\.png$/i.test(file)) return "image/png";
  if (/\.jpe?g$/i.test(file)) return "image/jpeg";
  return "application/octet-stream";
}

async function pdfText(bytes: Uint8Array) {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const document = await getDocumentProxy(bytes.slice(), {
    disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, maxImageSize: 4_000_000,
  });
  try {
    if (document.numPages > 120) throw new Error("PDF exceeds the 120 page text extraction limit.");
    const { text } = await extractText(document, { mergePages: true });
    return text.trim();
  } finally {
    await document.loadingTask.destroy();
  }
}

export async function prepareImport(files: File[], source: Source, account: string, dayFirst = true): Promise<Preview> {
  if (!account.trim() || account.length > 150) throw new Error("Enter an account label under 150 characters.");
  if (files.length > 1000 || files.reduce((sum, file) => sum + file.size, 0) > MAX_INPUT) throw new Error("Select at most 1,000 files and 100 MB.");
  const preview: Preview = { rows: [], skipped: 0, warnings: [] };
  const entries: FilePart[] = [];
  let expanded = 0;
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parts = /\.zip$/i.test(file.name) ? readArchive(bytes, MAX_INPUT - expanded) : [{ path: file.name, bytes }];
    for (const part of parts) {
      expanded += part.bytes.length;
      if (expanded > MAX_INPUT || entries.length >= 10_000) throw new Error("Expanded import exceeds the size limit.");
      if (!part.path.startsWith("__MACOSX/") && !baseName(part.path).startsWith(".")) entries.push(part);
    }
  }
  for (const file of entries) {
    const text = () => decode.decode(file.bytes).replace(/^\uFEFF/, "");
    const name = baseName(file.path);
    const thread = titleFor(file.path);
    try {
      if (source === "chatgpt" || source === "claude") {
        if (!/\.json$/i.test(name) || (entries.length > 1 && !/^conversations(?:[-_.]\d+)?\.json$/i.test(name))) { preview.skipped++; continue; }
        const { threads, skippedThreads } = normalizeMemoryChats(source, JSON.parse(text()));
        preview.skipped += skippedThreads;
        for (const chat of threads) {
          for (const [position, message] of chat.messages.entries()) {
            preview.rows.push({ source, account, thread: chat.externalId, externalId: message.externalId, title: chat.title, author: message.author,
              body: message.text, sentAt: message.sentAt, position });
          }
        }
        preview.warnings.push("Chat import includes visible text. Attachments, tool activity and inactive ChatGPT branches are excluded.");
      } else if (source === "mail" && /(?:\.eml|\.mbox|^mbox)$/i.test(name)) {
        await mail(file, account, preview);
      } else if (source === "whatsapp" && /\.txt$/i.test(name)) {
        const repeats = new Map<string, number>();
        const messages = whatsappMessages(text());
        for (const [position, message] of messages.entries()) {
          const key = JSON.stringify([message.date, message.author, message.text.trimEnd()]);
          const occurrence = repeats.get(key) ?? 0;
          repeats.set(key, occurrence + 1);
          preview.rows.push({ source, account, thread, externalId: await hash(key + occurrence), title: thread, author: message.author, body: message.text.trimEnd(), sentAt: whatsappDate(message.date, dayFirst), position });
        }
        if (!messages.length) preview.skipped++;
      } else if (source === "imessage" && /\.csv$/i.test(name)) {
        const [header, ...rows] = parseCsv(text());
        for (const [position, values] of rows.entries()) {
          const fields = Object.fromEntries((header ?? []).map((key, index) => [key.toLowerCase().replace(/[^a-z0-9]/g, ""), values[index]]));
          const author = pick(fields.sender, fields.from, fields.contact, fields.author) ?? "";
          const body = pick(fields.text, fields.message, fields.body, fields.content);
          if (!body) { preview.skipped++; continue; }
          const sent = pick(fields.date, fields.timestamp, fields.sentat, fields.time);
          const conversation = pick(fields.conversationid, fields.chatid, fields.conversation, fields.participants) ?? thread;
          preview.rows.push({ source, account, thread: conversation, externalId: pick(fields.guid, fields.messageid, fields.id) ?? await hash(JSON.stringify([sent, author, body])),
            title: pick(fields.conversation, fields.contact, fields.participants) ?? thread, author, body, sentAt: date(sent), position });
        }
      } else if (source === "calendar" && /\.ics$/i.test(name)) {
        const parsed = parseIcs(text());
        preview.warnings.push(...parsed.warnings);
        for (const [position, event] of parsed.events.entries()) preview.rows.push({
          source, account, thread: parsed.name ?? thread, externalId: event.uid + (event.overrides?.date ?? ""),
          title: event.title, author: "", body: event.notes, sentAt: event.start, position,
        });
      } else if (socialSources.has(source)) {
        if (!/\.(?:json|js|csv|html?)$/i.test(name) || privateFile.test(file.path)) { preview.skipped++; continue; }
        const social = socialFile.test(file.path) || source === "linkedin" && /^messages\.csv$/i.test(name);
        let items: Entry[] = [];
        if (/\.csv$/i.test(name) && social) {
          const [header, ...rows] = parseCsv(text());
          items = rows.map((row) => Object.fromEntries((header ?? []).map((key, i) => [key, row[i]])));
        } else if (/\.html?$/i.test(name) && social) {
          const template = document.createElement("template");
          template.innerHTML = text();
          items = [...template.content.querySelectorAll("a[href]")].map((link) => ({ url: link.getAttribute("href"), title: link.textContent }));
        } else if (/\.(?:json|js)$/i.test(name) && (social || source === "tiktok" && /user[_-]?data|tiktok/i.test(name))) {
          items = socialCandidates(parseSocialJson(text()), social);
        }
        let count = 0;
        for (const [position, item] of items.entries()) {
          const values = normalizeFields(item);
          if (!values.body && !values.url && !values.title) continue;
          const externalId = values.id ?? await hash(JSON.stringify([values.url, values.title, values.body, values.stamp]));
          preview.rows.push({ source, account, thread: file.path.replace(/(?:[-_.]part\d+)?\.[^.]+$/i, ""), externalId, title: values.title ?? values.url ?? thread,
            author: values.author ?? "", body: values.body, sentAt: values.stamp, position, url: values.url });
          count++;
        }
        if (!count) preview.skipped++;
      } else if (["notes", "files", "imessage", "whatsapp"].includes(source) && /\.(?:md|markdown|txt|pdf|html?|png|jpe?g|gif|webp|mp4|m4a|mp3|opus|ogg|heic)$/i.test(name)) {
        const attachment = !/\.(?:md|markdown|txt|html?)$/i.test(name);
        if (attachment && file.bytes.byteLength > MAX_ATTACHMENT) {
          preview.skipped++;
          preview.warnings.push("Some files exceeded the 5 MB attachment limit.");
          continue;
        }
        let body = attachment ? "" : /\.html?$/i.test(name) ? htmlText(text()) : text();
        if (/\.pdf$/i.test(name)) {
          try {
            body = await pdfText(file.bytes);
            if (!body) preview.warnings.push("Some PDFs contain no text layer. Their filenames and original files are available.");
          } catch {
            preview.warnings.push("Some PDFs could not be indexed. Their filenames and original files are available.");
          }
        }
        preview.rows.push({ source, account, thread: file.path, externalId: await hash(file.bytes), title: thread, author: "", body, position: 0,
          sentAt: null, ...(attachment ? { attachmentNames: [name], files: [{ name, mime: mediaType(name), data: encode(file.bytes) }] } : {}) });
      } else preview.skipped++;
    } catch {
      preview.skipped++;
      preview.warnings.push(`Couldn't read ${limit(name, 140)} as a ${sources[source]} export.`);
    }
  }
  if (source === "mail" && !preview.rows.length) preview.warnings.push("Use an MBOX mailbox or EML files. Convert Outlook PST/OLM to MBOX or EML first.");
  return finishPreview(preview, account);
}

function finishPreview(preview: Preview, account: string) {
  for (const row of preview.rows) {
    row.account = limit(account.trim(), 450);
    row.title = limit(row.title, 1500);
    row.thread = limit(row.thread, 1900);
    row.externalId = limit(row.externalId, 1900);
    row.author = limit(row.author, 1500);
    const body = limit(row.body, 900_000);
    if (body !== row.body) preview.warnings.push("Some text exceeded the per-record limit and was shortened.");
    row.body = body;
  }
  preview.warnings = [...new Set(preview.warnings)];
  return preview;
}

export async function prepareConnectedCalendar(id: string, account: string): Promise<Preview> {
  const { readConnectedCalendar } = await import("@/modules/connectivity/calendars");
  const events = await readConnectedCalendar(id);
  const position = Date.now();
  const rows = await Promise.all(events.map(async ({ key, event }): Promise<ImportRow> => ({
    source: "calendar", account, thread: await hash(JSON.stringify([id, key])),
    externalId: await hash(JSON.stringify([id, key, event])), title: event.title,
    body: event.notes, author: "", sentAt: event.start, position,
  })));
  return finishPreview({ rows, skipped: 0, warnings: ["Refresh adds new and edited events. Earlier snapshots stay in Memory."] }, account);
}

export async function clipRow(url: string, title: string, text: string): Promise<ImportRow> {
  const href = urlOf(url);
  if (!href) throw new Error("Enter an HTTP or HTTPS URL.");
  return { source: "clip", account: "Saved to Base", thread: href.slice(0,1900), externalId: await hash(JSON.stringify([href,title,text])),
    title: limit(title || href,1500), author: "", body: limit(text,900_000), sentAt: Date.now(), position: 0, url: href };
}
