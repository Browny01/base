import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { IconButton } from "@/design/ui";
import { pageFindKey, pageMatches } from "./editor/PageFind";

export function PageFindBar({ editor, focusRequest, close }: { editor: Editor | null; focusRequest: number; close: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [focusRequest]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const refresh = () => {
      const { doc, tr } = editor.state;
      const matches = pageMatches(doc, query);
      setCount(matches.length);
      const decorations = matches.map(({ from, to }, i) => Decoration.inline(from, to, {
        class: i === index % matches.length ? "page-find-match page-find-current" : "page-find-match",
      }));
      editor.view.dispatch(tr.setMeta(pageFindKey, DecorationSet.create(doc, decorations)).setMeta("addToHistory", false));
      editor.view.dom.querySelector(".page-find-current")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    const update = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) refresh();
    };
    refresh();
    editor.on("transaction", update);
    return () => { editor.off("transaction", update); };
  }, [editor, query, index]);

  useEffect(() => () => {
    if (editor && !editor.isDestroyed) {
      editor.view.dispatch(editor.state.tr.setMeta(pageFindKey, DecorationSet.empty).setMeta("addToHistory", false));
    }
  }, [editor]);

  const step = (direction: number) => {
    if (count) setIndex((current) => (current % count + direction + count) % count);
  };

  return (
    <div className="page-find-bar" role="search" aria-label="Find in page">
      <input ref={field} className="input" type="search" aria-label="Find in page" placeholder="Find in page…" value={query}
        onChange={(event) => { setIndex(0); setQuery(event.target.value); }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") close();
          else step(event.shiftKey ? -1 : 1);
        }} />
      <span className="faint tabular" role="status">{query ? count ? `${index % count + 1} of ${count}` : "No matches" : ""}</span>
      <IconButton icon={ChevronUp} label="Previous match" disabled={!count} onClick={() => step(-1)} />
      <IconButton icon={ChevronDown} label="Next match" disabled={!count} onClick={() => step(1)} />
      <IconButton icon={X} label="Close find" onClick={close} />
    </div>
  );
}
