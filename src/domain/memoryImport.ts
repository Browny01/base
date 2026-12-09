export type MemoryChatSource = "chatgpt" | "claude";

/** Source-relative identities are used together with a library's account ID. */
export interface MemoryChatThread {
  source: MemoryChatSource;
  externalId: string;
  title: string;
  messages: Array<{
    externalId: string;
    author: "user" | "assistant";
    text: string;
    sentAt: number | null;
  }>;
}

type Entry = Record<string, unknown>;
type Message = MemoryChatThread["messages"][number];
const object = (value: unknown): Entry | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Entry : undefined;
const string = (value: unknown) => typeof value === "string" && value.trim() ? value : undefined;

function timestamp(value: unknown) {
  const ms = typeof value === "number" ? value * 1000 : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? Math.trunc(ms) : null;
}

function chatGptMessages(thread: Entry): Message[] | null {
  const mapping = object(thread.mapping);
  let id = string(thread.current_node);
  if (!mapping || !id) return null;
  const seen = new Set<string>();
  const messages: Message[] = [];
  while (id) {
    if (seen.has(id)) return null;
    seen.add(id);
    if (!Object.hasOwn(mapping, id)) return null;
    const node = object(mapping[id]);
    if (!node) return null;
    const message = object(node.message);
    const role = object(message?.author)?.role;
    const content = object(message?.content);
    const hidden = object(message?.metadata)?.is_visually_hidden_from_conversation === true;
    if (!hidden && (role === "user" || role === "assistant") && Array.isArray(content?.parts)) {
      const text = content.parts.filter((part): part is string => typeof part === "string").join("\n").trim();
      if (text) messages.push({ externalId: string(message?.id) ?? id, author: role, text, sentAt: timestamp(message?.create_time) });
    }
    id = string(node.parent);
  }
  return messages.reverse();
}

function claudeMessages(thread: Entry): Message[] | null {
  if (!Array.isArray(thread.chat_messages)) return null;
  const messages: Message[] = [];
  for (const item of thread.chat_messages) {
    const message = object(item);
    if (!message) continue;
    const externalId = string(message.uuid);
    const author = message.sender === "human" ? "user" : message.sender === "assistant" ? "assistant" : null;
    const blocks = Array.isArray(message.content) ? message.content : [];
    const text = blocks.flatMap((block) => {
      const entry = object(block);
      return entry?.type === "text" && typeof entry.text === "string" ? [entry.text] : [];
    }).join("\n").trim() || string(message.text)?.trim();
    if (externalId && author && text) messages.push({ externalId, author, text, sentAt: timestamp(message.created_at) });
  }
  return messages;
}

/** Parses a conversations JSON file. Every imported message keeps its source ID. */
export function normalizeMemoryChats(source: MemoryChatSource, value: unknown) {
  if (!Array.isArray(value)) throw new Error("Expected an array of exported conversations.");
  const threads: MemoryChatThread[] = [];
  const seen = new Set<string>();
  let skippedThreads = 0;
  for (const item of value) {
    const thread = object(item);
    const externalId = thread && (source === "chatgpt" ? string(thread.id) ?? string(thread.conversation_id) : string(thread.uuid));
    const messages = thread && (source === "chatgpt" ? chatGptMessages(thread) : claudeMessages(thread));
    if (!externalId || !messages?.length || seen.has(externalId)) {
      skippedThreads++;
      continue;
    }
    seen.add(externalId);
    threads.push({
      source, externalId,
      title: string(thread?.[source === "chatgpt" ? "title" : "name"]) ?? "Untitled conversation",
      messages,
    });
  }
  return { threads, skippedThreads };
}
