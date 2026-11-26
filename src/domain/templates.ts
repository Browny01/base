import type { DocNode } from "./types";

/** Built-in page templates. User templates are pages with `isTemplate`. */
export interface BuiltinTemplate {
  id: string;
  name: string;
  description: string;
  doc: () => DocNode;
}

const p = (text?: string): DocNode => (text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" });
const h = (level: number, text: string): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const todo = (...items: string[]): DocNode => ({
  type: "taskList",
  content: items.map((t) => ({ type: "taskItem", attrs: { checked: false }, content: [p(t)] })),
});
const bullets = (...items: string[]): DocNode => ({
  type: "bulletList",
  content: items.map((t) => ({ type: "listItem", content: [p(t)] })),
});

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    id: "meeting",
    name: "Meeting notes",
    description: "Attendees, agenda, notes and follow-ups",
    doc: () => ({ type: "doc", content: [h(2, "Attendees"), bullets(""), h(2, "Agenda"), bullets(""), h(2, "Notes"), p(), h(2, "Action items"), todo("")] }),
  },
  {
    id: "weekly-review",
    name: "Weekly review",
    description: "Wins, lessons, priorities for next week",
    doc: () => ({ type: "doc", content: [h(2, "Wins"), bullets(""), h(2, "What didn't go well"), bullets(""), h(2, "Lessons"), p(), h(2, "Next week's priorities"), todo("", "", "")] }),
  },
  {
    id: "project-brief",
    name: "Project brief",
    description: "Problem, goals, scope, risks",
    doc: () => ({ type: "doc", content: [h(2, "Problem"), p(), h(2, "Goals"), bullets(""), h(2, "Scope"), p(), h(2, "Risks"), bullets(""), h(2, "Milestones"), todo("")] }),
  },
  {
    id: "daily",
    name: "Daily note",
    description: "Focus, log and gratitude",
    doc: () => ({ type: "doc", content: [h(3, "Focus"), todo(""), h(3, "Log"), p(), h(3, "Grateful for"), p()] }),
  },
];

/** Fresh deep copy of a document's top-level blocks, for inserting into another page. */
export function templateBlocks(doc: DocNode | null): DocNode[] {
  return doc?.content ? structuredClone(doc.content) : [];
}
