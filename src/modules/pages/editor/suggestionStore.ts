import { create } from "zustand";
import type { LucideIcon } from "lucide-react";

/** One popup shared by the slash menu and the page-link picker. Rendered by <SuggestionPopup/>. */
export interface SuggestionItem {
  id: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
  group?: string;
  run: () => void;
}

interface SuggestionState {
  open: boolean;
  kind: "slash" | "link" | null;
  items: SuggestionItem[];
  index: number;
  rect: DOMRect | null;
  query: string;
}

export const useSuggestion = create<SuggestionState>(() => ({ open: false, kind: null, items: [], index: 0, rect: null, query: "" }));

export function suggestionKeyDown(e: KeyboardEvent): boolean {
  const s = useSuggestion.getState();
  if (!s.open) return false;
  const n = s.items.length;
  if (e.key === "ArrowDown") {
    useSuggestion.setState({ index: n ? (s.index + 1) % n : 0 });
    return true;
  }
  if (e.key === "ArrowUp") {
    useSuggestion.setState({ index: n ? (s.index - 1 + n) % n : 0 });
    return true;
  }
  if (e.key === "Enter" || e.key === "Tab") {
    const item = s.items[s.index];
    if (!item) return false;
    item.run();
    return true;
  }
  if (e.key === "Escape") {
    useSuggestion.setState({ open: false });
    return true;
  }
  return false;
}
