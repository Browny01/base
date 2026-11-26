import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { BookOpenText, ChevronDown, Lock, NotebookPen, PenLine, Plus } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState } from "@/design/ui";
import { getOrCreateDailyNote, patchRecord, useData } from "@/data/store";
import { newEntry, newEntryMenu, openReview } from "./journalActions";
import { addDays, parseLocalDate, today } from "@/domain/dates";
import { ENERGY_LABELS, MOOD_LABELS, isReview, kindLabel, promptFor, DEFAULT_PROMPTS } from "@/domain/journal";
import type { Page } from "@/domain/types";
import { forgetRecent, navigate, useUi } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { deletePage } from "@/app/shell/Sidebar";
import type { JournalFilter } from "@/app/routes";
import { pageTitle } from "@/app/routeMeta";
import { Scale } from "./JournalBar";

type Row = { type: "month"; key: string; label: string } | { type: "entry"; key: string; page: Page; date: string };

const entryDate = (p: Page) => p.journalDate ?? p.dailyDate ?? "";

export default function JournalView({ filter, scrollKey }: { filter: JournalFilter; scrollKey: string }) {
  const pages = useData((s) => s.tables.pages);
  const pv = useData((s) => s.versions.pages);
  const blur = useUi((s) => s.blurPrivate);
  const prompts = useUi((s) => s.journalPrompts);
  const bodyRef = useRef<HTMLDivElement>(null);
  const t = today();

  const entries = useMemo(() => {
    const out: Page[] = [];
    for (const p of pages.values()) {
      if (p.deletedAt || (!p.journalKind && !p.dailyDate)) continue;
      if (filter === "reviews" && !isReview(p.journalKind)) continue;
      if (filter === "entries" && isReview(p.journalKind)) continue;
      // Empty daily notes aren't journal entries yet.
      if (p.dailyDate && !p.journalKind && !p.content.trim() && !p.mood && !p.energy) continue;
      out.push(p);
    }
    return out.sort((a, b) => entryDate(b).localeCompare(entryDate(a)) || b.createdAt - a.createdAt);
  }, [pages, pv, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const out: Row[] = [];
    let month = "";
    for (const p of entries) {
      const d = entryDate(p);
      const m = d.slice(0, 7);
      if (m !== month) {
        month = m;
        out.push({ type: "month", key: `m:${m}`, label: d ? parseLocalDate(`${m}-01`).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "Undated" });
      }
      out.push({ type: "entry", key: p.id, page: p, date: d });
    }
    return out;
  }, [entries]);

  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => bodyRef.current,
    estimateSize: (i) => (rows[i]!.type === "month" ? 40 : 58),
    overscan: 10,
    paddingEnd: 48,
    getItemKey: (i) => rows[i]!.key,
  });

  const prompt = promptFor(t, prompts.length ? prompts : DEFAULT_PROMPTS);
  const daily = useMemo(() => [...pages.values()].find((p) => p.dailyDate === t && !p.deletedAt), [pages, pv, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const setDaily = (patch: Partial<Page>, label: string) => {
    const note = daily ?? getOrCreateDailyNote(t);
    patchRecord("pages", note.id, patch, label);
  };

  return (
    <>
      <PaneHeader
        actions={
          <DropdownMenu align="end" width={300} trigger={<Button size="sm"><Plus strokeWidth={1.75} /> New entry <ChevronDown strokeWidth={1.75} /></Button>} items={newEntryMenu()} />
        }
      />
      <div className="view-toolbar" role="tablist" aria-label="Journal filters">
        {(["all", "entries", "reviews"] as const).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className="view-tab" onClick={() => navigate({ kind: "journal", filter: f })}>
            {f === "all" ? "All" : f === "entries" ? "Entries" : "Reviews"}
          </button>
        ))}
        <span className="view-count tabular">{entries.length.toLocaleString()} {entries.length === 1 ? "entry" : "entries"}</span>
      </div>
      <PaneBody scrollKey={scrollKey} bodyRef={bodyRef}>
        <div className="journal-top">
          <div className="journal-prompt">
            <div className="faint journal-prompt-label">Today's prompt</div>
            <div className="journal-prompt-text">{prompt}</div>
            <div className="journal-prompt-actions">
              <Button size="sm" variant="secondary" onClick={() => newEntry("entry", prompt)}><PenLine strokeWidth={1.75} /> Write about this</Button>
              <Button size="sm" variant="ghost" onClick={() => navigate({ kind: "daily" })}><NotebookPen strokeWidth={1.75} /> Today's note</Button>
            </div>
          </div>
          <div className="journal-today">
            <div className="faint journal-prompt-label">How are you today?</div>
            <Scale label="Mood" value={daily?.mood} labels={MOOD_LABELS} onChange={(mood) => setDaily({ mood }, "Set mood")} />
            <Scale label="Energy" value={daily?.energy} labels={ENERGY_LABELS} onChange={(energy) => setDaily({ energy }, "Set energy")} />
            <MoodTrend pages={pages} version={pv} />
          </div>
        </div>
        {!entries.length ? (
          <EmptyState icon={BookOpenText} title={filter === "reviews" ? "No reviews yet" : "No entries yet"}
            actions={<Button variant="secondary" onClick={() => (filter === "reviews" ? openReview("weekly") : newEntry())}><Plus strokeWidth={1.75} /> {filter === "reviews" ? "Review this week" : "New entry"}</Button>}>
            Daily notes, free writing, gratitude, decisions and periodic reviews all live here. Reviews pull in what you actually did that week, month or year.
          </EmptyState>
        ) : (
          <div className="vrows journal-list" role="list" style={{ height: v.getTotalSize() }}>
            {v.getVirtualItems().map((vi) => {
              const r = rows[vi.index]!;
              if (r.type === "month") {
                return <div key={vi.key} className="journal-month" style={{ transform: `translateY(${vi.start}px)`, height: vi.size }}>{r.label}</div>;
              }
              return <EntryRow key={vi.key} page={r.page} date={r.date} start={vi.start} size={vi.size} blur={blur} />;
            })}
          </div>
        )}
      </PaneBody>
    </>
  );
}

function EntryRow({ page, date, start, size, blur }: { page: Page; date: string; start: number; size: number; blur: boolean }) {
  const d = date ? parseLocalDate(date) : null;
  const kind = page.journalKind ? kindLabel(page.journalKind) : "Daily note";
  const preview = page.content.replace(/\s+/g, " ").trim().slice(0, 160);
  const title = page.dailyDate && !page.journalKind ? kind : pageTitle(page.title) === "Untitled" ? kind : pageTitle(page.title);
  return (
    <ContextMenu
      items={[
        { label: page.private ? "Make visible" : "Make private", onSelect: () => {
          patchRecord("pages", page.id, { private: !page.private }, "Toggle private");
          if (!page.private) forgetRecent({ kind: "page", id: page.id });
        } },
        { type: "separator" },
        { label: "Move to trash", danger: true, onSelect: () => deletePage(page.id) },
      ]}
    >
      <button
        role="listitem"
        className="journal-row"
        style={{ transform: `translateY(${start}px)`, height: size }}
        onClick={(e) => navigate(page.dailyDate && !page.journalKind ? { kind: "daily", date: page.dailyDate } : { kind: "page", id: page.id }, { newTab: e.metaKey || e.ctrlKey })}
      >
        <span className="journal-date">
          {d && <span className="journal-day tabular">{d.getDate()}</span>}
          {d && <span className="faint">{d.toLocaleDateString(undefined, { weekday: "short" })}</span>}
        </span>
        <span className="journal-body">
          <span className="journal-title">
            <span className="truncate">{title}</span>
            {page.journalKind && page.journalKind !== "entry" && title !== kind && <span className="chip">{kind}</span>}
            {page.private && <Lock size={12} strokeWidth={2} className="faint" aria-label="Private" />}
          </span>
          <span className="journal-preview faint truncate" data-blur={(page.private && blur) || undefined}>{preview || "Empty"}</span>
        </span>
        {(page.mood || page.energy) && (
          <span className="journal-scores faint" title={`Mood: ${MOOD_LABELS[page.mood ?? 0] || "—"} · Energy: ${ENERGY_LABELS[page.energy ?? 0] || "—"}`}>
            {page.mood ? (
              <span className="mini-scale" aria-label={`Mood ${page.mood} of 5`}>
                {[1, 2, 3, 4, 5].map((n) => <span key={n} data-on={n <= page.mood! || undefined} />)}
              </span>
            ) : null}
          </span>
        )}
      </button>
    </ContextMenu>
  );
}

/** Mood (and energy) over the last 30 days, from daily notes and entries. */
function MoodTrend({ pages, version }: { pages: Map<string, Page>; version: number }) {
  const t = today();
  const points = useMemo(() => {
    const by = new Map<string, { m: number[]; e: number[] }>();
    for (const p of pages.values()) {
      if (p.deletedAt) continue;
      const d = p.journalDate ?? p.dailyDate;
      if (!d || d < addDays(t, -29) || d > t) continue;
      const b = by.get(d) ?? by.set(d, { m: [], e: [] }).get(d)!;
      if (p.mood) b.m.push(p.mood);
      if (p.energy) b.e.push(p.energy);
    }
    return Array.from({ length: 30 }, (_, i) => {
      const d = addDays(t, i - 29);
      const b = by.get(d);
      const avg = (xs: number[] | undefined) => (xs?.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
      return { d, mood: avg(b?.m), energy: avg(b?.e) };
    });
  }, [pages, version, t]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!points.some((p) => p.mood || p.energy)) return <div className="faint journal-trend-empty">Rate your mood and energy to see how they change over the month.</div>;
  const W = 240;
  const H = 44;
  const x = (i: number) => (i / 29) * (W - 8) + 4;
  const y = (v: number) => H - 4 - ((v - 1) / 4) * (H - 8);
  const path = (key: "mood" | "energy") => {
    let d = "";
    points.forEach((p, i) => {
      const v = p[key];
      if (v === null) return;
      d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    return d;
  };
  return (
    <figure className="journal-trend">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Mood and energy, last 30 days">
        <path d={path("energy")} className="trend-energy" />
        <path d={path("mood")} className="trend-mood" />
        {points.map((p, i) => p.mood !== null && <circle key={p.d} cx={x(i)} cy={y(p.mood)} r={2} className="trend-mood-dot" />)}
      </svg>
      <figcaption className="faint"><span className="legend-mood" /> Mood <span className="legend-energy" /> Energy · 30 days</figcaption>
    </figure>
  );
}
