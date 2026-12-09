import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Columns2, Maximize2, Search, Link2, FilePlus, FileStack, FileX, Hash, History, MoreHorizontal, Pin, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import { patchRecord, restoreFromTrash, useData, tagsOf, findOrCreateTag, addTag, removeTag, setTemplate, createPageFromTemplate } from "@/data/store";
import { VersionHistoryDialog } from "./PageExtras";
import { formatRelativeTime } from "@/domain/dates";
import { wordCount } from "@/domain/doc";
import type { Page } from "@/domain/types";
import { navigate, toggleSplit, useUi, togglePageExpanded } from "@/state/ui";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { deletePage } from "@/app/shell/Sidebar";
import { newPage } from "@/app/actions";
import { BlockEditor, type BlockEditorHandle } from "./editor/BlockEditor";
import { eventToCombo, isOverlayOpen } from "@/app/shortcuts";
import { PageFindBar } from "./PageFindBar";
import { isTauri } from "@/data/tauri";
import { toast } from "@/state/toasts";
import { pageLink } from "@/app/pageLinks";
import { JournalBar } from "../journal/JournalBar";

const TITLE_SAVE_DELAY = 350;
const RecordView = lazy(() => import("../databases/RecordView"));

export default function PageView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const page = useData((s) => s.tables.pages.get(id));
  if (!page) {
    return (
      <>
        <PaneHeader title="Not found" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={FileX} title="Page not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "pages" })}>All pages</Button>}>
            It may belong to another workspace or was permanently deleted.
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
            actions={<Button variant="secondary" onClick={() => restoreFromTrash("pages", id)}><RotateCcw strokeWidth={1.75} /> Restore</Button>}
          >
            Deleted {formatRelativeTime(page.deletedAt)}. Restoring brings it back with its content and subpages.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  // A record's body opens as the record, with its properties.
  if (page.recordId) return <Suspense fallback={null}><RecordView id={page.recordId} scrollKey={scrollKey} /></Suspense>;
  return <DocumentView key={id} page={page} scrollKey={scrollKey} />;
}

function autosize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
}

export function DocumentView({ page, scrollKey, extraActions }: { page: Page; scrollKey: string; extraActions?: React.ReactNode }) {
  const id = page.id;
  const [title, setTitle] = useState(page.title);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<BlockEditorHandle | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingTitle = useRef<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [find, setFind] = useState(0);
  const [editorInstance, setEditorInstance] = useState<BlockEditorHandle["editor"] | null>(null);
  const { focused } = usePane();
  const previousFocus = useRef<HTMLElement | null>(null);

  function openFind() {
    setFind((current) => current + 1);
  }

  useEffect(() => {
    if (!focused) return;
    function onFind(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || eventToCombo(event) !== "mod+f" || isOverlayOpen()) return;
      event.preventDefault();
      if (!find) previousFocus.current = document.activeElement as HTMLElement | null;
      openFind();
    }
    window.addEventListener("keydown", onFind);
    return () => window.removeEventListener("keydown", onFind);
  }, [focused, find]);

  function closeFind() {
    setFind(0);
    if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true });
    else editor.current?.editor.view.focus();
    previousFocus.current = null;
  }

  const flushTitle = () => {
    clearTimeout(timer.current);
    if (pendingTitle.current === null) return;
    patchRecord("pages", id, { title: pendingTitle.current }, "Rename page", { undoable: false });
    pendingTitle.current = null;
  };
  useEffect(() => () => flushTitle(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Adopt renames made elsewhere (sidebar, other pane).
  useEffect(() => {
    if (pendingTitle.current === null && document.activeElement !== titleRef.current) setTitle(page.title);
  }, [page.title]);
  useLayoutEffect(() => {
    const element = titleRef.current;
    if (!element) return;
    autosize(element);
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      autosize(element);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [title]);

  useEffect(() => {
    if (!page.title && !page.content) titleRef.current?.focus();
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const words = wordCount(page.content);

  return (
    <>
      <PaneHeader
        title={title.trim() || "Untitled"}
        actions={
          <>
            {extraActions}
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
                ...(!page.private && !isTauri() ? [{ label: "Copy page link", icon: Link2, onSelect: () => {
                  void navigator.clipboard.writeText(pageLink(page.workspaceId, id))
                    .then(() => toast({ title: "Page link copied" }))
                    .catch(() => toast({ title: "Clipboard unavailable", tone: "danger" }));
                } }] : []),
                { label: "Find in page", icon: Search, onSelect: openFind },
                { label: "Full width", icon: Maximize2, checked: page.fullWidth, onSelect: () =>
                  patchRecord("pages", id, { fullWidth: !page.fullWidth }, "Change page width") },
                { label: "Version history", icon: History, onSelect: () => setHistoryOpen(true) },
                { label: page.isTemplate ? "Stop using as template" : "Use as template", icon: FileStack, onSelect: () => setTemplate(id, !page.isTemplate) },
                ...(page.isTemplate
                  ? [{ label: "New page from this template", icon: FilePlus, onSelect: () => {
                      const p = createPageFromTemplate(page.doc ?? { type: "doc", content: [] });
                      navigate({ kind: "page", id: p.id });
                    } }]
                  : []),
                { type: "separator" },
                { label: "Move to trash", icon: Trash2, danger: true, onSelect: () => deletePage(id) },
              ]}
            />
          </>
        }
      />
      <PaneBody scrollKey={scrollKey} className="doc-scroll">
        {find > 0 && <PageFindBar editor={editorInstance} focusRequest={find} close={closeFind} />}
        <article className="doc" data-full-width={page.fullWidth || undefined}>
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
              pendingTitle.current = v;
              clearTimeout(timer.current);
              timer.current = setTimeout(flushTitle, TITLE_SAVE_DELAY);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || (e.key === "ArrowDown" && titleRef.current?.selectionStart === title.length)) {
                e.preventDefault();
                flushTitle();
                editor.current?.focusStart();
              }
            }}
            onBlur={flushTitle}
          />
          <div className="doc-meta faint">
            <span>Edited {formatRelativeTime(page.updatedAt)} · {words.toLocaleString()} {words === 1 ? "word" : "words"}</span>
            <TagsRow pageId={id} />
          </div>
          {(page.journalKind || page.dailyDate) && <JournalBar page={page} onInsert={(nodes) => editor.current?.append(nodes)} />}
          {page.isTemplate && <div className="template-banner">Template · insert it from the / menu, or use “New page from this template”</div>}
          <BlockEditor
            pageId={id}
            onReady={(h) => { editor.current = h; setEditorInstance(h.editor); }}
            onArrowUpAtStart={() => {
              const el = titleRef.current;
              el?.focus();
              el?.setSelectionRange(el.value.length, el.value.length);
            }}
          />
        </article>
      </PaneBody>
      <VersionHistoryDialog pageId={id} open={historyOpen} onOpenChange={setHistoryOpen} />
    </>
  );
}

function TagsRow({ pageId }: { pageId: string }) {
  const rv = useData((s) => s.versions.relations);
  const tv = useData((s) => s.versions.tags);
  const allTags = useData((s) => s.tables.tags);
  const tags = useMemo(() => tagsOf(pageId), [pageId, rv, tv]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const options = useMemo(() => {
    const have = new Set(tags.map((t) => t.id));
    const query = q.trim().toLowerCase().replace(/^#/, "");
    return [...allTags.values()]
      .filter((t) => !t.deletedAt && !have.has(t.id) && t.name.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [allTags, tags, q, tv]); // eslint-disable-line react-hooks/exhaustive-deps
  const exact = [...allTags.values()].some((t) => !t.deletedAt && t.name.toLowerCase() === q.trim().toLowerCase().replace(/^#/, ""));

  const add = (name: string) => {
    if (!name.trim()) return;
    addTag(pageId, findOrCreateTag(name));
    setQ("");
  };

  return (
    <span className="tags-row">
      {tags.map((t) => (
        <span key={t.id} className="tag-chip">
          <button className="tag-chip-name" onClick={() => navigate({ kind: "tag", id: t.id })}>
            <span className="tag-dot" style={{ background: t.color }} />
            {t.name}
          </button>
          <button className="tag-chip-x" aria-label={`Remove tag ${t.name}`} onClick={() => removeTag(pageId, t.id)}>
            <X size={11} strokeWidth={2.25} />
          </button>
        </span>
      ))}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button className="tag-add" aria-label="Add tag">
            {tags.length ? <Plus size={12} strokeWidth={2} /> : <><Hash size={12} strokeWidth={2} /> Add tag</>}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="menu tag-popover" align="start" sideOffset={6} collisionPadding={8}>
            <input
              autoFocus
              className="input"
              placeholder="Tag name…"
              value={q}
              aria-label="Tag name"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add(q.trim() ? q : (options[0]?.name ?? ""));
                }
              }}
            />
            <div style={{ marginTop: 4 }}>
              {options.map((t) => (
                <button key={t.id} className="menu-item" style={{ width: "100%" }} onClick={() => add(t.name)}>
                  <span className="tag-dot" style={{ background: t.color }} /> {t.name}
                </button>
              ))}
              {q.trim() && !exact && (
                <button className="menu-item" style={{ width: "100%" }} onClick={() => add(q)}>
                  <Plus size={14} /> Create “{q.trim().replace(/^#/, "")}”
                </button>
              )}
              {!options.length && !q.trim() && <div className="menu-label">Type to create a tag</div>}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </span>
  );
}
