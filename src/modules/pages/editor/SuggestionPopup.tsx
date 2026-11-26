import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSuggestion } from "./suggestionStore";

/** Floating list for slash commands and page links, anchored to the caret. */
export function SuggestionPopup() {
  const { open, items, index, rect, kind } = useSuggestion();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !rect || !ref.current) return;
    const h = ref.current.offsetHeight;
    const w = ref.current.offsetWidth;
    const below = rect.bottom + 6 + h < window.innerHeight - 8;
    setPos({
      left: Math.min(rect.left, window.innerWidth - w - 8),
      top: below ? rect.bottom + 6 : Math.max(8, rect.top - h - 6),
    });
  }, [open, rect, items.length]);

  useEffect(() => {
    ref.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!open || !items.length) return null;
  let lastGroup: string | undefined;
  return createPortal(
    <div
      ref={ref}
      className="menu suggest"
      role="listbox"
      aria-label={kind === "slash" ? "Insert block" : "Link to page"}
      data-state="open"
      style={{ position: "fixed", left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {kind === "link" && <div className="menu-label">Link to page</div>}
      {items.map((item, i) => {
        const Icon = item.icon;
        const header = item.group && item.group !== lastGroup ? item.group : null;
        lastGroup = item.group;
        return (
          <div key={item.id}>
            {header && <div className="menu-label">{header}</div>}
            <div
              role="option"
              aria-selected={i === index}
              data-index={i}
              className="menu-item"
              data-highlighted={i === index ? "" : undefined}
              onMouseMove={() => i !== index && useSuggestion.setState({ index: i })}
              onClick={() => item.run()}
            >
              {Icon && <span className="suggest-icon"><Icon strokeWidth={1.75} /></span>}
              <span className="grow truncate">{item.label}</span>
              {item.hint && <span className="menu-hint mono">{item.hint}</span>}
            </div>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
