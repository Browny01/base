import { useEffect, useMemo, useState } from "react";
import { Archive, CircleCheck, FilePlus, Inbox, Lightbulb, Link2, StickyNote, Zap } from "lucide-react";
import { Button, ContextMenu, EmptyState, IconButton, Kbd } from "@/design/ui";
import { processCapture, useData, patchRecord } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import type { Capture, Id } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { isEditableTarget, isOverlayOpen } from "@/app/shortcuts";
import { openCapture } from "@/app/actions";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";

const KIND_ICON = { note: StickyNote, task: CircleCheck, idea: Lightbulb, link: Link2 };

function convert(c: Capture, into: "task" | "page" | "archive") {
  const created = processCapture(c.id, into);
  const undo = { label: "Undo", run: () => patchRecord("captures", c.id, { processedAt: null }, "Restore capture") };
  if (into === "task") toast({ title: "Converted to task", action: { label: "Open", run: () => navigate({ kind: "tasks", view: "anytime" }) } });
  else if (into === "page" && created) toast({ title: "Converted to page", action: { label: "Open", run: () => navigate({ kind: "page", id: created }) } });
  else toast({ title: "Archived", action: undo });
}

export function InboxView({ scrollKey }: { scrollKey: string }) {
  const tables = useData((s) => s.tables);
  const version = useData((s) => s.versions.captures);
  const { focused } = usePane();
  const [selected, setSelected] = useState<Id | null>(null);

  const items = useMemo(
    () => [...tables.captures.values()].filter((c) => !c.deletedAt && !c.processedAt).sort((a, b) => b.createdAt - a.createdAt),
    // Version signals changes to the in-place map.
    [tables, version],
  );

  useEffect(() => {
    if (!focused) return;
    const onNew = (e: Event) => {
      e.preventDefault();
      openCapture();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return;
      if (isOverlayOpen()) return;
      const i = items.findIndex((c) => c.id === selected);
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelected(items[Math.min(items.length - 1, i + 1)]?.id ?? null);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelected(items[Math.max(0, i - 1)]?.id ?? null);
      } else if (i >= 0 && (e.key === "t" || e.key === "p" || e.key === "e")) {
        e.preventDefault();
        const c = items[i]!;
        setSelected(items[i + 1]?.id ?? items[i - 1]?.id ?? null);
        convert(c, e.key === "t" ? "task" : e.key === "p" ? "page" : "archive");
      }
    };
    window.addEventListener("base:new", onNew);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("base:new", onNew);
      window.removeEventListener("keydown", onKey);
    };
  }, [focused, items, selected]);

  return (
    <>
      <PaneHeader
        actions={
          <Button size="sm" onClick={openCapture}>
            <Zap strokeWidth={1.75} /> Capture <Kbd keys="q" />
          </Button>
        }
      />
      <PaneBody scrollKey={scrollKey}>
        {items.length === 0 ? (
          <EmptyState icon={Inbox} title="Inbox zero" actions={<Button variant="secondary" onClick={openCapture}><Zap strokeWidth={1.75} /> Capture something</Button>}>
            Press <Kbd keys="q" /> from anywhere to capture a thought. Process captures here into tasks or pages.
          </EmptyState>
        ) : (
          <div className="inbox-list" role="listbox" aria-label="Inbox">
            <div className="inbox-hint muted">
              <span><Kbd keys="t" /> to task</span>
              <span><Kbd keys="p" /> to page</span>
              <span><Kbd keys="e" /> archive</span>
            </div>
            {items.map((c) => {
              const Icon = KIND_ICON[c.kind];
              return (
                <ContextMenu
                  key={c.id}
                  items={[
                    { label: "Convert to task", icon: CircleCheck, hint: "T", onSelect: () => convert(c, "task") },
                    { label: "Convert to page", icon: FilePlus, hint: "P", onSelect: () => convert(c, "page") },
                    { type: "separator" },
                    { label: "Archive", icon: Archive, hint: "E", onSelect: () => convert(c, "archive") },
                  ]}
                >
                  <div role="option" aria-selected={selected === c.id} className="inbox-row" onClick={() => setSelected(c.id)}>
                    <Icon className="inbox-kind" strokeWidth={1.75} />
                    <div className="grow">
                      <div className="inbox-text selectable">{c.text}</div>
                      <div className="inbox-meta faint">{c.kind[0]!.toUpperCase() + c.kind.slice(1)} · {formatRelativeTime(c.createdAt)}</div>
                    </div>
                    <div className="inbox-actions">
                      <IconButton icon={CircleCheck} size="sm" label="Convert to task" onClick={(e) => (e.stopPropagation(), convert(c, "task"))} />
                      <IconButton icon={FilePlus} size="sm" label="Convert to page" onClick={(e) => (e.stopPropagation(), convert(c, "page"))} />
                      <IconButton icon={Archive} size="sm" label="Archive" onClick={(e) => (e.stopPropagation(), convert(c, "archive"))} />
                    </div>
                  </div>
                </ContextMenu>
              );
            })}
          </div>
        )}
      </PaneBody>
    </>
  );
}
