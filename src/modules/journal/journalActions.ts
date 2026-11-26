import { NotebookPen } from "lucide-react";
import type { MenuEntry } from "@/design/ui";
import { createJournalEntry, findJournalEntry } from "@/data/store";
import { today } from "@/domain/dates";
import { JOURNAL_KINDS, isReview, previousPeriod } from "@/domain/journal";
import type { JournalKind } from "@/domain/types";
import { navigate, useUi } from "@/state/ui";

/** Opens (or creates) the review for the period containing `date`. */
export function openReview(kind: JournalKind, date = today()) {
  const page = createJournalEntry(kind, date, { private: useUi.getState().privateByDefault });
  navigate({ kind: "page", id: page.id });
}

export function newEntry(kind: JournalKind = "entry", prompt?: string) {
  const page = createJournalEntry(kind, today(), { prompt, private: useUi.getState().privateByDefault });
  navigate({ kind: "page", id: page.id });
}

export function newEntryMenu(): MenuEntry[] {
  const t = today();
  return [
    { label: "Today's note", icon: NotebookPen, onSelect: () => navigate({ kind: "daily" }) },
    { type: "separator" },
    ...JOURNAL_KINDS.filter((k) => !isReview(k.id)).map((k) => ({ label: k.label, hint: k.description, onSelect: () => newEntry(k.id) })),
    { type: "separator" },
    { type: "label", label: "Reviews" },
    { label: findJournalEntry("weekly", t) ? "This week's review" : "Review this week", onSelect: () => openReview("weekly") },
    { label: "Review last week", onSelect: () => openReview("weekly", previousPeriod("weekly", t)) },
    { label: "Review this month", onSelect: () => openReview("monthly") },
    { label: "Review last month", onSelect: () => openReview("monthly", previousPeriod("monthly", t)) },
    { label: "Review this quarter", onSelect: () => openReview("quarterly") },
    { label: "Review this year", onSelect: () => openReview("yearly") },
  ];
}

