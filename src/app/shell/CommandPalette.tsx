import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as RDialog from "@radix-ui/react-dialog";
import { Building2, CircleCheck, Clock, CornerDownLeft, Database, FileSearch, FileText, FolderKanban, GraduationCap, Hash, Library, Repeat, Rows3, Search, Target, Trash2, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useUi, navigate, openTab } from "@/state/ui";
import { collectionIndex, useData } from "@/data/store";
import { titleProp } from "@/domain/database";
import { fuzzyMatch } from "@/domain/fuzzy";
import { searchContent } from "@/data/search";
import type { SearchHit } from "@/domain/search";
import { isTaskOpen } from "@/domain/types";
import { Kbd } from "@/design/ui";
import { shortcutById } from "../shortcuts";
import { getCommands } from "../actions";
import { MODULES, PRIMARY_NAV } from "../modules";
import { TASK_VIEWS, routeKey, type Route } from "../routes";
import { pageTitle, routeMeta, storeTitleOf } from "../routeMeta";

interface Item {
  id: string;
  label: string;
  sub?: string;
  group: string;
  icon: LucideIcon;
  shortcut?: string;
  /** Route items can open in a new tab with ⌘↵. */
  route?: Route;
  run?: () => void;
  indices?: number[];
  score?: number;
}

const GROUP_ORDER = ["Recent", "Navigate", "Create", "Projects", "People", "Goals", "Habits", "Learning", "Databases", "Pages", "Records", "Resources", "Content", "Tags", "Tasks", "Layout", "Appearance", "Data", "General"];
const PER_GROUP = 8;

function Highlight({ text, indices }: { text: string; indices?: number[] }): ReactNode {
  if (!indices?.length) return text;
  const set = new Set(indices);
  const out: ReactNode[] = [];
  let buf = "";
  let marked = false;
  for (let i = 0; i < text.length; i++) {
    const m = set.has(i);
    if (m !== marked && buf) {
      out.push(marked ? <mark key={i}>{buf}</mark> : buf);
      buf = "";
    }
    marked = m;
    buf += text[i];
  }
  if (buf) out.push(marked ? <mark key="end">{buf}</mark> : buf);
  return out;
}

function navItems(): Item[] {
  const items: Item[] = PRIMARY_NAV.map((m) => ({ id: `nav:${m.id}`, label: m.label, group: "Navigate", icon: m.icon, route: m.route }));
  for (const v of TASK_VIEWS) {
    items.push({ id: `nav:tasks:${v.id}`, label: v.label, sub: "My tasks", group: "Navigate", icon: CircleCheck, route: { kind: "tasks", view: v.id } });
  }
  for (const m of MODULES) items.push({ id: `nav:${m.id}`, label: m.label, group: "Navigate", icon: m.icon, route: m.route });
  items.push({ id: "nav:trash", label: "Trash", group: "Navigate", icon: Trash2, route: { kind: "trash" } });
  return items;
}

export function CommandPalette() {
  const mode = useUi((s) => s.paletteOpen);
  const open = mode !== false;
  const close = () => useUi.setState({ paletteOpen: false });
  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && close()}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" style={{ zIndex: "var(--z-palette)" as never }} />
        <RDialog.Content className="dialog palette" aria-label="Command palette">
          <RDialog.Title className="sr-only">Command palette</RDialog.Title>
          <RDialog.Description className="sr-only">Search pages, tasks and commands</RDialog.Description>
          {open && <PaletteBody mode={mode} onClose={close} />}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

function PaletteBody({ mode, onClose }: { mode: "all" | "goto"; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const deferred = useDeferredValue(query);
  const listRef = useRef<HTMLDivElement>(null);
  const [contentHits, setContentHits] = useState<{ q: string; hits: SearchHit[] }>({ q: "", hits: [] });
  // Full-text search runs in the worker; results arrive a moment after title matches.
  useEffect(() => {
    const q = deferred.trim();
    if (q.length < 2) return setContentHits({ q, hits: [] });
    let live = true;
    void searchContent(q, 12).then((hits) => live && setContentHits({ q, hits }));
    return () => {
      live = false;
    };
  }, [deferred]);
  const tables = useData((s) => s.tables);
  const recent = useUi((s) => s.recent);

  const results = useMemo(() => {
    const q = deferred.trim();
    const pageTitleOf = storeTitleOf;
    const out: Item[] = [];
    const commands: Item[] =
      mode === "goto"
        ? []
        : getCommands().map((c) => ({ id: `cmd:${c.id}`, label: c.label, group: c.group, icon: c.icon, shortcut: c.shortcut, run: c.run }));
    const nav = navItems();

    if (!q) {
      for (const r of recent.slice(0, 5)) {
        if (r.kind === "page" && (!tables.pages.get(r.id) || tables.pages.get(r.id)!.private)) continue;
        const meta = routeMeta(r, pageTitleOf);
        out.push({ id: `recent:${routeKey(r)}`, label: meta.title, group: "Recent", icon: r.kind === "page" ? FileText : Clock, route: r });
      }
      if (mode === "all") out.push(...commands.filter((c) => c.group === "Create"));
      out.push(...nav.slice(0, 4).concat(nav.slice(4 + TASK_VIEWS.length)).map((n) => n));
      return out;
    }

    const consider = (item: Item, text: string, keywords = "") => {
      const m = fuzzyMatch(q, text) ?? (keywords ? fuzzyMatch(q, keywords) : null);
      if (m) out.push({ ...item, score: m.score, indices: fuzzyMatch(q, text)?.indices });
    };
    for (const n of nav) consider(n, n.label, n.sub);
    for (const c of commands) {
      const def = getCommands().find((x) => `cmd:${x.id}` === c.id);
      consider(c, c.label, def?.keywords);
    }
    // Entity search. Linear scan is ~5ms for 50k titles; Phase 2 moves this to a
    // worker-backed index (see docs/PERFORMANCE.md).
    let pageHits = 0;
    for (const p of tables.pages.values()) {
      if (p.deletedAt || p.private || p.recordId) continue;
      const title = pageTitle(p.title);
      let m = fuzzyMatch(q, title);
      // Aliases match too; highlight only applies to the title.
      if (!m && p.aliases?.length) {
        const am = p.aliases.map((a) => fuzzyMatch(q, a)).find(Boolean);
        if (am) m = { score: am.score - 5, indices: [] };
      }
      if (m) {
        out.push({ id: `page:${p.id}`, label: title, group: "Pages", icon: FileText, route: { kind: "page", id: p.id }, score: m.score, indices: m.indices });
        if (++pageHits > 200) break;
      }
    }
    for (const pr of tables.projects.values()) {
      if (pr.deletedAt) continue;
      const m = fuzzyMatch(q, pr.name);
      if (m) out.push({ id: `project:${pr.id}`, label: pr.name, group: "Projects", icon: FolderKanban, route: { kind: "project", id: pr.id }, score: m.score + 50, indices: m.indices });
    }
    for (const g of tables.goals.values()) {
      if (g.deletedAt) continue;
      const m = fuzzyMatch(q, g.name);
      if (m) out.push({ id: `goal:${g.id}`, label: g.name, group: "Goals", icon: Target, route: { kind: "goal", id: g.id }, score: m.score + 40, indices: m.indices });
    }
    for (const h of tables.habits.values()) {
      if (h.deletedAt) continue;
      const m = fuzzyMatch(q, h.name);
      if (m) out.push({ id: `habit:${h.id}`, label: h.name, group: "Habits", icon: Repeat, route: { kind: "habit", id: h.id }, score: m.score + 40, indices: m.indices });
    }
    for (const c of tables.collections.values()) {
      if (c.deletedAt) continue;
      const m = fuzzyMatch(q, c.name);
      if (m) out.push({ id: `collection:${c.id}`, label: c.name, group: "Databases", icon: Database, route: { kind: "database", id: c.id }, score: m.score + 45, indices: m.indices });
    }
    for (const p of tables.people.values()) {
      if (p.deletedAt) continue;
      const m = fuzzyMatch(q, p.name);
      if (m) out.push({ id: `person:${p.id}`, label: p.name, sub: p.kind === "organisation" ? "Organisation" : p.role || undefined, group: "People", icon: p.kind === "organisation" ? Building2 : User, route: { kind: "person", id: p.id }, score: m.score + 40, indices: m.indices });
    }
    for (const sk of tables.skills.values()) {
      if (sk.deletedAt) continue;
      const m = fuzzyMatch(q, sk.name);
      if (m) out.push({ id: `skill:${sk.id}`, label: sk.name, group: "Learning", icon: GraduationCap, route: { kind: "skill", id: sk.id }, score: m.score + 35, indices: m.indices });
    }
    for (const li of tables.learningItems.values()) {
      if (li.deletedAt) continue;
      const m = fuzzyMatch(q, li.title);
      if (m) out.push({ id: `learning:${li.id}`, label: li.title, sub: li.author || "Library", group: "Learning", icon: GraduationCap, route: { kind: "learning", view: "library" }, score: m.score + 10, indices: m.indices });
    }
    for (const r of tables.resources.values()) {
      if (r.deletedAt) continue;
      const tm = fuzzyMatch(q, r.title);
      const m = tm ?? (r.fileName ? fuzzyMatch(q, r.fileName) : null);
      if (m) out.push({ id: `resource:${r.id}`, label: r.title, sub: r.collection || r.kind, group: "Resources", icon: Library, route: { kind: "resource", id: r.id }, score: m.score + 20, indices: tm ? tm.indices : [] });
    }
    // Record titles: one pass over the cached per-database index, capped like pages.
    let recordHits = 0;
    outer: for (const [cid, recs] of collectionIndex()) {
      const c = tables.collections.get(cid);
      if (!c || c.deletedAt) continue;
      const tp = titleProp(c);
      for (const r of recs) {
        const title = r.values[tp.id];
        if (typeof title !== "string" || !title) continue;
        const m = fuzzyMatch(q, title);
        if (m) {
          out.push({ id: `record:${r.id}`, label: title, sub: c.name, group: "Records", icon: Rows3, route: { kind: "record", id: r.id }, score: m.score - 2, indices: m.indices });
          if (++recordHits > 200) break outer;
        }
      }
    }
    for (const tag of tables.tags.values()) {
      if (tag.deletedAt) continue;
      const m = fuzzyMatch(q, tag.name);
      if (m) out.push({ id: `tag:${tag.id}`, label: `#${tag.name}`, group: "Tags", icon: Hash, route: { kind: "tag", id: tag.id }, score: m.score, indices: m.indices.map((i) => i + 1) });
    }
    if (contentHits.q === q) {
      const titled = new Set(out.filter((o) => o.group === "Pages").map((o) => o.id));
      for (const h of contentHits.hits) {
        if (h.kind !== "page" || titled.has(`page:${h.id}`) || !tables.pages.get(h.id) || tables.pages.get(h.id)!.private) continue;
        out.push({ id: `content:${h.id}`, label: h.title, sub: h.snippet, group: "Content", icon: FileSearch, route: { kind: "page", id: h.id }, score: h.score });
      }
    }
    if (mode === "all") {
      let taskHits = 0;
      for (const t of tables.tasks.values()) {
        if (t.deletedAt || !isTaskOpen(t)) continue;
        const m = fuzzyMatch(q, t.title);
        if (m) {
          out.push({
            id: `task:${t.id}`,
            label: t.title,
            group: "Tasks",
            icon: CircleCheck,
            run: () => {
              navigate({ kind: "tasks", view: "anytime" });
              requestAnimationFrame(() => useUi.setState({ selection: { kind: "task", id: t.id }, inspectorOpen: true }));
            },
            score: m.score,
            indices: m.indices,
          });
          if (++taskHits > 200) break;
        }
      }
    }
    return out;
    // `deferred` drives recomputation; table contents are read at that moment.
  }, [deferred, mode, tables, recent, contentHits]);

  // Group, order and cap.
  const grouped = useMemo(() => {
    const byGroup = new Map<string, Item[]>();
    for (const r of results) (byGroup.get(r.group) ?? byGroup.set(r.group, []).get(r.group)!).push(r);
    const flat: Item[] = [];
    const sections: Array<{ group: string; items: Item[] }> = [];
    const groups = [...byGroup.keys()].sort((a, b) => {
      if (!deferred.trim()) return GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b);
      const best = (g: string) => Math.max(...byGroup.get(g)!.map((i) => i.score ?? 0));
      return best(b) - best(a);
    });
    for (const g of groups) {
      const items = byGroup.get(g)!;
      if (deferred.trim()) items.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      const capped = items.slice(0, deferred.trim() ? PER_GROUP : 12);
      sections.push({ group: g, items: capped });
      flat.push(...capped);
    }
    return { flat, sections };
  }, [results, deferred]);

  useEffect(() => setActive(0), [deferred]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const execute = (item: Item | undefined, newTab = false) => {
    if (!item) return;
    (document.activeElement as HTMLElement | null)?.blur();
    onClose();
    if (item.route) {
      if (newTab) openTab(item.route);
      else navigate(item.route);
    } else item.run?.();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const n = grouped.flat.length;
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      setActive((a) => (n ? (a + 1) % n : 0));
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      setActive((a) => (n ? (a - 1 + n) % n : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(grouped.flat[active], e.metaKey || e.ctrlKey);
    } else if (e.key === "Home") {
      setActive(0);
    } else if (e.key === "End") {
      setActive(Math.max(0, n - 1));
    }
  };

  let index = -1;
  return (
    <>
      <div className="palette-input-row">
        <Search strokeWidth={1.75} />
        <input
          autoFocus
          className="palette-input"
          placeholder={mode === "goto" ? "Go to page or view…" : "Search or run a command…"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={grouped.flat[active] ? `pal-${active}` : undefined}
          spellCheck={false}
        />
        {mode === "goto" && <span className="palette-mode">Go to</span>}
      </div>
      <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {grouped.sections.map((s) => (
          <div key={s.group} role="group" aria-label={s.group}>
            <div className="palette-group">{s.group}</div>
            {s.items.map((item) => {
              index++;
              const i = index;
              const Icon = item.icon;
              const sc = item.shortcut ? shortcutById(item.shortcut) : undefined;
              return (
                <div
                  key={item.id}
                  id={`pal-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className="palette-item"
                  onPointerMove={() => i !== active && setActive(i)}
                  onClick={(e) => execute(item, e.metaKey || e.ctrlKey)}
                >
                  <Icon strokeWidth={1.75} />
                  <span className="truncate">
                    <Highlight text={item.label} indices={item.indices} />
                    {item.sub && <span className="palette-sub">{item.sub}</span>}
                  </span>
                  {sc && <Kbd keys={sc.keys[0]!} />}
                </div>
              );
            })}
          </div>
        ))}
        {!grouped.flat.length && <div className="palette-empty">No results for “{query}”</div>}
      </div>
      <div className="palette-foot">
        <span><Kbd keys="arrowup" /><Kbd keys="arrowdown" /> Navigate</span>
        <span><CornerDownLeft size={12} /> Open</span>
        <span><Kbd keys="mod+enter" /> New tab</span>
        <span style={{ marginLeft: "auto" }}><Kbd keys="escape" /> Close</span>
      </div>
    </>
  );
}
