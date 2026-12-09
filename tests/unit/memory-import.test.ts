import { expect, it } from "vitest";
import { normalizeMemoryChats } from "@/domain/memoryImport";

it("imports only visible messages on the selected ChatGPT branch", () => {
  const result = normalizeMemoryChats("chatgpt", [{
    id: "thread", title: "Plans", current_node: "answer",
    mapping: {
      prompt: { parent: null, message: { author: { role: "user" }, content: { parts: ["First question"] }, create_time: 123 } },
      hidden: { parent: "prompt", message: { author: { role: "assistant" }, content: { parts: ["Internal text"] }, metadata: { is_visually_hidden_from_conversation: true } } },
      answer: { parent: "hidden", message: { id: "selected", author: { role: "assistant" }, content: { parts: ["Current answer"] } } },
      alternative: { parent: "prompt", message: { author: { role: "assistant" }, content: { parts: ["Alternate answer"] } } },
    },
  }, { id: "corrupt", current_node: "cycle", mapping: { cycle: { parent: "cycle" } } }]);
  expect(result.skippedThreads).toBe(1);
  expect(result.threads[0]?.messages).toEqual([
    { externalId: "prompt", author: "user", sentAt: 123_000, text: "First question" },
    { externalId: "selected", author: "assistant", sentAt: null, text: "Current answer" },
  ]);
});

it("keeps Claude message identity and excludes non-text blocks", () => {
  const thread = { uuid: "thread", name: "Plans", chat_messages: [{
    uuid: "message", sender: "human", created_at: "2026-09-01T12:00:00Z",
    content: [{ type: "image", source: "binary" }, { type: "text", text: "Keep this" }],
  }] };
  const result = normalizeMemoryChats("claude", [thread, thread]);
  expect(result.skippedThreads).toBe(1);
  expect(result.threads[0]?.messages).toEqual([
    { externalId: "message", author: "user", sentAt: Date.parse("2026-09-01T12:00:00Z"), text: "Keep this" },
  ]);
});
