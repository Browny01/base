import { useCallback, useMemo, useState } from "react";
import { ArrowRight, FileText, Inbox, Pin, Sun, Zap } from "lucide-react";
import { useData, createCapture, toggleTaskDone } from "@/data/store";
import { formatLongDate, formatRelativeTime, greeting, today } from "@/domain/dates";
import { isTaskOpen, type Id } from "@/domain/types";
import { navigate, setSelection, useUi } from "@/state/ui";
import { Kbd } from "@/design/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { pageTitle } from "@/app/routeMeta";
import { TaskRow } from "../tasks/TaskRow";

const TODAY_LIMIT = 8;

function SectionHead({ title, count, onMore, moreLabel = "View all" }: { title: string; count?: number; onMore?: () => void; moreLabel?: string }) {
  return (
    <div className="home-section-head">
      <h2>{title}</h2>
      {count !== undefined && <span className="faint tabular">{count}</span>}
      {onMore && (
        <button className="home-more" onClick={onMore}>
          {moreLabel} <ArrowRight size={12} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

export function HomeView({ scrollKey }: { scrollKey: string }) {
  const tables = useData((s) => s.tables);
  const v = useData((s) => s.versions);
  const selection = useUi((s) => (s.selection?.kind === "task" ? s.selection.id : null));
  const [keep, setKeep] = useState<Set<Id>>(() => new Set());
  const [capture, setCapture] = useState("");

  const data = useMemo(() => {
    const t = today();
    const todayTasks = [...tables.tasks.values()]
      .filter((x) => !x.deletedAt && (isTaskOpen(x) || keep.has(x.id)) && !x.someday && ((x.dueDate && x.dueDate <= t) || (x.startDate && x.startDate <= t)))
      .sort((a, b) => (a.priority || 9) - (b.priority || 9) || a.sortKey - b.sortKey);
    const pages = [...tables.pages.values()].filter((p) => !p.deletedAt);
    const recent = [...pages].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);
    const pinned = pages.filter((p) => p.pinned).sort((a, b) => a.sortKey - b.sortKey);
    const inbox = [...tables.captures.values()].filter((c) => !c.deletedAt && !c.processedAt).sort((a, b) => b.createdAt - a.createdAt);
    return { todayTasks, recent, pinned, inbox };
    // Versions signal changes to the in-place maps.
  }, [tables, v.tasks, v.pages, v.captures, keep]);

  const onToggle = useCallback((id: Id) => {
    setKeep((k) => new Set(k).add(id));
    toggleTaskDone(id);
  }, []);
  const onSelect = useCallback((id: Id) => setSelection({ kind: "task", id }), []);

  const submitCapture = () => {
    const text = capture.trim();
    if (!text) return;
    createCapture(text, /^https?:\/\/\S+$/.test(text) ? "link" : "note");
    setCapture("");
    toast({ title: "Captured to Inbox", duration: 2500 });
  };

  const open = data.todayTasks.filter((t) => isTaskOpen(t)).length;

  return (
    <>
      <PaneHeader />
      <PaneBody scrollKey={scrollKey}>
        <div className="home">
          <header className="home-hero">
            <h1>{greeting()}</h1>
            <p className="muted">
              {formatLongDate()} · {open ? `${open} ${open === 1 ? "task" : "tasks"} for today` : "Nothing due today"}
              {data.inbox.length ? ` · ${data.inbox.length} in inbox` : ""}
            </p>
          </header>

          <label className="home-capture">
            <Zap strokeWidth={1.75} />
            <input
              placeholder="Capture a thought, task or link…"
              value={capture}
              onChange={(e) => setCapture(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submitCapture()}
              aria-label="Quick capture"
            />
            {capture ? <Kbd keys="enter" /> : <Kbd keys="q" />}
          </label>

          <div className="home-grid">
            <section className="home-section">
              <SectionHead title="Today" count={open} onMore={() => navigate({ kind: "tasks", view: "today" })} />
              {data.todayTasks.length ? (
                <div role="listbox" aria-label="Today's tasks" className="home-list">
                  {data.todayTasks.slice(0, TODAY_LIMIT).map((t) => (
                    <TaskRow key={t.id} id={t.id} selected={selection === t.id} editing={false} onSelect={onSelect} onToggle={onToggle} onEdit={() => {}} />
                  ))}
                  {data.todayTasks.length > TODAY_LIMIT && (
                    <button className="home-overflow" onClick={() => navigate({ kind: "tasks", view: "today" })}>
                      {data.todayTasks.length - TODAY_LIMIT} more
                    </button>
                  )}
                </div>
              ) : (
                <div className="home-empty">
                  <Sun size={14} strokeWidth={1.75} /> A clear day. Schedule tasks with <Kbd keys="t" /> from any task list.
                </div>
              )}

              <SectionHead title="Inbox" count={data.inbox.length} onMore={() => navigate({ kind: "inbox" })} moreLabel="Process" />
              {data.inbox.length ? (
                <div className="home-list">
                  {data.inbox.slice(0, 4).map((c) => (
                    <button key={c.id} className="home-link" onClick={() => navigate({ kind: "inbox" })}>
                      <Inbox strokeWidth={1.75} />
                      <span className="truncate">{c.text.split("\n")[0]}</span>
                      <span className="faint">{formatRelativeTime(c.createdAt)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="home-empty">Inbox zero. Press <Kbd keys="q" /> anywhere to capture.</div>
              )}
            </section>

            <section className="home-section">
              {data.pinned.length > 0 && (
                <>
                  <SectionHead title="Pinned" />
                  <div className="home-list">
                    {data.pinned.map((p) => (
                      <button key={p.id} className="home-link" onClick={() => navigate({ kind: "page", id: p.id })}>
                        <Pin strokeWidth={1.75} />
                        <span className="truncate">{pageTitle(p.title)}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <SectionHead title="Recently edited" onMore={() => navigate({ kind: "pages" })} />
              {data.recent.length ? (
                <div className="home-list">
                  {data.recent.map((p) => (
                    <button key={p.id} className="home-link" onClick={() => navigate({ kind: "page", id: p.id })}>
                      <FileText strokeWidth={1.75} />
                      <span className="truncate">{pageTitle(p.title)}</span>
                      <span className="faint">{formatRelativeTime(p.updatedAt)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="home-empty">No pages yet.</div>
              )}
            </section>
          </div>
        </div>
      </PaneBody>
    </>
  );
}
