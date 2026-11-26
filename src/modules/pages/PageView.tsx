import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Columns2, FilePlus, FileX, MoreHorizontal, Pin, RotateCcw, Trash2 } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import { patchRecord, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import type { Page } from "@/domain/types";
import { navigate, toggleSplit, useUi, togglePageExpanded } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { deletePage } from "@/app/shell/Sidebar";
import { newPage } from "@/app/actions";

const SAVE_DELAY = 350;

/**
 * Phase 1 document surface: Craft-style layout with a plain-text body.
 * Phase 2 replaces the body with the block editor (docs/ROADMAP.md).
 */
export default function PageView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const page = useData((s) => s.tables.pages.get(id));
  if (!page) {
    return (
      <>
        <PaneHeader title="Not found" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={FileX} title="Page not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "pages" })}>All pages</Button>}>
            It may belong to another workspace or was permanently removed.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  if (page.deletedAt) {
    return (
      <>
        <PaneHeader />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState
            icon={Trash2}
            title="This page is in the trash"
            actions={<Button variant="secondary" onClick={() => patchRecord("pages", id, { deletedAt: null }, "Restore page")}><RotateCcw strokeWidth={1.75} /> Restore</Button>}
          >
            Deleted {formatRelativeTime(page.deletedAt)}. Restoring brings it back with its content intact.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  return <Editor key={id} page={page} scrollKey={scrollKey} />;
}

function autosize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
}

function Editor({ page, scrollKey }: { page: Page; scrollKey: string }) {
  const [title, setTitle] = useState(page.title);
  const [content, setContent] = useState(page.content);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<Partial<Page>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = page.id;

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = {};
    // Typing is not pushed to the app undo stack; the textarea's native undo covers it.
    if (Object.keys(patch).length) patchRecord("pages", id, patch, "Edit page", { undoable: false });
  }, [id]);

  const schedule = (patch: Partial<Page>) => {
    Object.assign(pending.current, patch);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  };

  // Flush on unmount and when the window is hidden, so nothing typed is lost.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [flush]);

  // Adopt external changes (e.g. undo, other pane) when not mid-edit.
  useEffect(() => {
    if (!("title" in pending.current) && document.activeElement !== titleRef.current) setTitle(page.title);
    if (!("content" in pending.current) && document.activeElement !== bodyRef.current) setContent(page.content);
  }, [page.title, page.content]);

  useLayoutEffect(() => autosize(titleRef.current), [title]);
  useLayoutEffect(() => autosize(bodyRef.current), [content]);

  useEffect(() => {
    if (!page.title && !page.content) titleRef.current?.focus();
    else if (!useUi.getState().paletteOpen) bodyRef.current?.focus({ preventScroll: true });
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const words = content.trim() ? content.trim().split(/\s+/).length : 0;

  return (
    <>
      <PaneHeader
        title={title.trim() || "Untitled"}
        actions={
          <>
            <IconButton
              icon={Pin}
              label={page.pinned ? "Unpin from sidebar" : "Pin to sidebar"}
              aria-pressed={page.pinned}
              onClick={() => patchRecord("pages", id, { pinned: !page.pinned }, page.pinned ? "Unpin page" : "Pin page")}
            />
            <DropdownMenu
              align="end"
              trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
              items={[
                { label: "Add subpage", icon: FilePlus, onSelect: () => (togglePageExpanded(id, true), newPage({ parentId: id })) },
                { label: "Open in split view", icon: Columns2, onSelect: () => {
                  if (!useUi.getState().panes.secondary) toggleSplit();
                  navigate({ kind: "page", id }, { pane: "secondary" });
                } },
                { type: "separator" },
                { label: "Delete page", icon: Trash2, danger: true, onSelect: () => deletePage(id) },
              ]}
            />
          </>
        }
      />
      <PaneBody scrollKey={scrollKey} className="doc-scroll">
        <article className="doc" onClick={(e) => e.target === e.currentTarget && bodyRef.current?.focus()}>
          <textarea
            ref={titleRef}
            className="doc-title"
            rows={1}
            placeholder="Untitled"
            value={title}
            aria-label="Page title"
            onChange={(e) => {
              const v = e.target.value.replace(/\n/g, "");
              setTitle(v);
              schedule({ title: v });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || (e.key === "ArrowDown" && titleRef.current?.selectionStart === title.length)) {
                e.preventDefault();
                bodyRef.current?.focus();
                bodyRef.current?.setSelectionRange(0, 0);
              }
            }}
            onBlur={flush}
          />
          <div className="doc-meta faint">
            Edited {formatRelativeTime(page.updatedAt)} · {words.toLocaleString()} {words === 1 ? "word" : "words"}
          </div>
          <textarea
            ref={bodyRef}
            className="doc-body"
            placeholder="Start writing…"
            value={content}
            aria-label="Page content"
            spellCheck
            onChange={(e) => {
              setContent(e.target.value);
              schedule({ content: e.target.value });
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" && bodyRef.current?.selectionStart === 0) {
                e.preventDefault();
                titleRef.current?.focus();
              }
            }}
            onBlur={flush}
          />
        </article>
      </PaneBody>
    </>
  );
}
