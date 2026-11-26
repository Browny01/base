import { addDays, parseLocalDate, toLocalDate } from "./dates";
import { startOfWeek } from "./calendar";
import type { DocNode, JournalKind, LocalDate } from "./types";

export const REVIEW_KINDS: JournalKind[] = ["weekly", "monthly", "quarterly", "yearly"];
export const isReview = (k: JournalKind | null | undefined) => !!k && REVIEW_KINDS.includes(k);

export const JOURNAL_KINDS: Array<{ id: JournalKind; label: string; description: string }> = [
  { id: "entry", label: "Journal entry", description: "Free-form writing" },
  { id: "gratitude", label: "Gratitude", description: "Three things you're grateful for" },
  { id: "decision", label: "Decision", description: "Context, options, choice and expected outcome" },
  { id: "achievement", label: "Achievement", description: "Something you're proud of" },
  { id: "lesson", label: "Lesson learned", description: "What happened and what you'll do differently" },
  { id: "milestone", label: "Personal milestone", description: "A moment worth remembering" },
  { id: "weekly", label: "Weekly review", description: "Look back on the week" },
  { id: "monthly", label: "Monthly review", description: "Look back on the month" },
  { id: "quarterly", label: "Quarterly review", description: "Look back on the quarter" },
  { id: "yearly", label: "Yearly review", description: "Look back on the year" },
];
export const kindLabel = (k: JournalKind) => JOURNAL_KINDS.find((x) => x.id === k)?.label ?? "Entry";

/** The date range a review covers (inclusive). Non-review entries cover their own day. */
export function periodOf(kind: JournalKind, date: LocalDate): { from: LocalDate; to: LocalDate } {
  const d = parseLocalDate(date);
  switch (kind) {
    case "weekly": {
      const from = startOfWeek(date);
      return { from, to: addDays(from, 6) };
    }
    case "monthly":
      return { from: toLocalDate(new Date(d.getFullYear(), d.getMonth(), 1)), to: toLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
    case "quarterly": {
      const q = Math.floor(d.getMonth() / 3) * 3;
      return { from: toLocalDate(new Date(d.getFullYear(), q, 1)), to: toLocalDate(new Date(d.getFullYear(), q + 3, 0)) };
    }
    case "yearly":
      return { from: `${d.getFullYear()}-01-01`, to: `${d.getFullYear()}-12-31` };
    default:
      return { from: date, to: date };
  }
}

/** The previous period's anchor date (for "review last week" etc.). */
export function previousPeriod(kind: JournalKind, date: LocalDate): LocalDate {
  const { from } = periodOf(kind, date);
  return periodOf(kind, addDays(from, -1)).from;
}

export function periodLabel(kind: JournalKind, date: LocalDate): string {
  const { from } = periodOf(kind, date);
  const d = parseLocalDate(from);
  switch (kind) {
    case "weekly":
      return `Week of ${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
    case "monthly":
      return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    case "quarterly":
      return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
    case "yearly":
      return String(d.getFullYear());
    default:
      return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
}

export const MOOD_LABELS = ["", "Very low", "Low", "Okay", "Good", "Great"];
export const ENERGY_LABELS = ["", "Drained", "Tired", "Steady", "Energised", "Buzzing"];

export const DEFAULT_PROMPTS = [
  "What would make today a good day?",
  "What's one thing you're grateful for right now?",
  "What did you learn yesterday?",
  "What's taking up most of your attention, and does it deserve it?",
  "What are you avoiding, and why?",
  "Who helped you recently? How could you thank them?",
  "What would you do today if you had twice the energy?",
  "What's a small win from the last few days?",
  "Which of your goals did you move forward this week?",
  "What would you tell yourself a year ago?",
  "What drained you recently, and what restored you?",
  "What's one decision you've been putting off?",
];

/** Same prompt all day, a different one each day. */
export function promptFor(date: LocalDate, prompts: string[] = DEFAULT_PROMPTS): string {
  const list = prompts.filter((p) => p.trim());
  if (!list.length) return DEFAULT_PROMPTS[0]!;
  const day = Math.floor(parseLocalDate(date).getTime() / 86_400_000);
  return list[((day % list.length) + list.length) % list.length]!;
}

const p = (text?: string): DocNode => (text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" });
const h = (text: string): DocNode => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const bullets = (n: number): DocNode => ({ type: "bulletList", content: Array.from({ length: n }, () => ({ type: "listItem", content: [p()] })) });
const numbered = (n: number): DocNode => ({ type: "orderedList", content: Array.from({ length: n }, () => ({ type: "listItem", content: [p()] })) });

export function journalTemplate(kind: JournalKind, prompt?: string): DocNode {
  const c = (...content: DocNode[]): DocNode => ({ type: "doc", content });
  switch (kind) {
    case "gratitude":
      return c(h("Three things I'm grateful for"), numbered(3), h("Why they matter"), p());
    case "decision":
      return c(h("Context"), p(), h("Options"), bullets(2), h("Decision"), p(), h("Why"), p(), h("Expected outcome"), p(), h("Revisit on"), p());
    case "achievement":
      return c(h("What I achieved"), p(), h("What made it possible"), p(), h("What's next"), p());
    case "lesson":
      return c(h("What happened"), p(), h("What I learned"), p(), h("What I'll do differently"), p());
    case "milestone":
      return c(h("The moment"), p(), h("Why it matters"), p());
    case "weekly":
      return c(h("Wins"), bullets(1), h("What didn't go well"), bullets(1), h("Lessons"), p(), h("Next week's priorities"), numbered(3));
    case "monthly":
      return c(h("Highlights"), bullets(1), h("Progress on goals"), p(), h("What to stop, start, continue"), bullets(3), h("Focus for next month"), numbered(3));
    case "quarterly":
      return c(h("What moved forward"), p(), h("What stalled, and why"), p(), h("Goals to adjust"), bullets(1), h("Priorities for next quarter"), numbered(3));
    case "yearly":
      return c(h("The year in a sentence"), p(), h("Biggest achievements"), bullets(3), h("Lessons"), bullets(3), h("Who mattered"), p(), h("Intentions for next year"), numbered(3));
    default:
      return prompt ? c({ type: "blockquote", content: [p(prompt)] }, p()) : c(p());
  }
}
