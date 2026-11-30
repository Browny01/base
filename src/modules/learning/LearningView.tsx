import { useCallback, useMemo, useState } from "react";
import { GraduationCap, Library, Plus, Timer } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState, Kbd } from "@/design/ui";
import { createLearningItem, createSkill, learningIndex, patchRecord, runningEntry, setLearningStatus, setSkillLevel, softDelete, startTimer, stopTimer, useData } from "@/data/store";
import { addDays, today } from "@/domain/dates";
import { startOfWeek } from "@/domain/calendar";
import { itemRatio, LEARNING_KINDS, LEARNING_STATUSES, learningKind, learningStatusLabel, prioritiseSkills, PRIORITY_LABEL, SKILL_KINDS } from "@/domain/learning";
import { hoursLabel } from "@/domain/insights";
import type { Id, LearningItem, LearningKind, LearningStatus, Skill, SkillKind } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import type { LearningView as View } from "@/app/routes";
import { ProgressBar } from "../projects/projectUi";
import { Bars, Stat, useNewShortcut } from "../common/ui6";
import { KIND_ICON, LearningItemDialog, LevelDots } from "./learningUi";
import "../common/modules.css";

const TABS: Array<{ id: View; label: string }> = [
  { id: "dashboard", label: "Dashboard" },
  { id: "skills", label: "Skills & interests" },
  { id: "library", label: "Library" },
];

export function useLearning() {
  const skills = useData((s) => s.tables.skills);
  const items = useData((s) => s.tables.learningItems);
  useData((s) => s.versions.skills);
  useData((s) => s.versions.learningItems);
  useData((s) => s.versions.timeEntries);
  useData((s) => s.versions.tasks);
  return { skills, items, index: learningIndex() };
}

export default function LearningView({ view, scrollKey }: { view: View; scrollKey: string }) {
  const { focused } = usePane();
  const [composing, setComposing] = useState(false);
  const onNew = useCallback(() => setComposing(true), []);
  useNewShortcut(focused, onNew);
  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant={view === "library" ? "secondary" : "ghost"} onClick={() => (navigate({ kind: "learning", view: "library" }), setComposing(true))}><Library strokeWidth={1.75} /> Add to library</Button>
            {view !== "library" && <Button size="sm" onClick={() => (view === "dashboard" && navigate({ kind: "learning", view: "skills" }), setComposing(true))}><Plus strokeWidth={1.75} /> New skill <Kbd keys="c" /></Button>}
          </>
        }
      />
      <div className="view-toolbar" role="tablist" aria-label="Learning views">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={view === t.id} className="view-tab" onClick={() => navigate({ kind: "learning", view: t.id })}>{t.label}</button>)}
      </div>
      <PaneBody scrollKey={scrollKey}>
        {view === "dashboard" ? <Dashboard /> : view === "skills" ? <SkillsList composing={composing} onCloseComposer={() => setComposing(false)} /> : <LibraryList composing={composing} onCloseComposer={() => setComposing(false)} />}
      </PaneBody>
    </>
  );
}

// ---- Dashboard -----------------------------------------------------------------

function Dashboard() {
  const { skills, items, index } = useLearning();
  const entries = useData((s) => s.tables.timeEntries);
  const tasks = useData((s) => s.tables.tasks);
  const [editing, setEditing] = useState<LearningItem | null>(null);
  const t = today();
  const live = [...skills.values()].filter((s) => !s.deletedAt && !s.archivedAt);
  const focus = prioritiseSkills(live).slice(0, 6);
  const allItems = [...items.values()].filter((i) => !i.deletedAt);
  const active = allItems.filter((i) => i.status === "active");
  const queued = allItems.filter((i) => i.status === "queued").sort((a, b) => a.sortKey - b.sortKey).slice(0, 6);
  const year = t.slice(0, 4);
  const finishedYear = allItems.filter((i) => i.status === "done" && i.finishedAt?.startsWith(year)).length;

  // Study minutes per day for the last 14 days (entries tagged with a skill or library item).
  const days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
  const study = useMemo(() => {
    const per = new Map(days.map((d) => [d, 0]));
    const t0 = new Date(`${days[0]}T00:00`).getTime();
    const now = Date.now();
    for (const e of entries.values()) {
      if (e.deletedAt || e.start < t0) continue;
      const sid = e.skillId ?? (e.taskId ? tasks.get(e.taskId)?.skillId : null);
      if (!sid && !e.learningId) continue;
      const d = new Date(e.start);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (per.has(key)) per.set(key, per.get(key)! + ((e.end ?? now) - e.start) / 60_000);
    }
    return per;
  }, [entries, tasks, index, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const weekFrom = startOfWeek(t);
  const weekMin = [...study.entries()].filter(([d]) => d >= weekFrom).reduce((s, [, m]) => s + m, 0);
  const openPractice = [...index.tasksOf.values()].flat().filter((x) => x.status !== "done" && x.status !== "cancelled");

  if (!live.length && !allItems.length) {
    return (
      <EmptyState icon={GraduationCap} title="Start your learning dashboard"
        actions={<>
          <Button variant="secondary" onClick={() => navigate({ kind: "skill", id: createSkill({ name: "New skill" }).id })}><Plus strokeWidth={1.75} /> Add a skill</Button>
          <Button variant="ghost" onClick={() => navigate({ kind: "learning", view: "library" })}><Library strokeWidth={1.75} /> Add a book or course</Button>
        </>}>
        Track skills and interests with current and target levels, a roadmap, practice tasks and study time. Keep books, courses, articles, videos and podcasts in one library.
      </EmptyState>
    );
  }

  return (
    <div className="mod-page">
      <div className="mod-stats">
        <Stat label="Skills & interests" value={live.length} />
        <Stat label="Study time this week" value={hoursLabel(weekMin * 60_000)} />
        <Stat label="In progress" value={active.length} sub={`${queued.length} up next`} />
        <Stat label={`Finished in ${year}`} value={finishedYear} />
        <Stat label="Open practice tasks" value={openPractice.length} />
      </div>
      <div className="mod-grid">
        <section className="mod-card">
          <div className="goal-section-head"><h3>Focus</h3><button className="home-more" onClick={() => navigate({ kind: "learning", view: "skills" })}>All</button></div>
          <p className="faint mod-hint">Ordered by priority, then by the gap to your target level.</p>
          {focus.map((s) => <SkillLine key={s.id} s={s} minutes={index.minutesOf.get(s.id) ?? 0} />)}
          {!focus.length && <div className="faint mod-links-empty">No skills yet.</div>}
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Study, last 14 days</h3><span className="faint tabular">{hoursLabel([...study.values()].reduce((a, b) => a + b, 0) * 60_000)}</span></div>
          <Bars maxLabels={7} ariaLabel="Study minutes per day" data={days.map((d) => ({ label: d.slice(8), values: [Math.round(study.get(d) ?? 0)] }))} series={[{ name: "Minutes", color: "var(--accent)" }]} format={(n) => `${n} min`} />
          <p className="faint mod-hint">Start a study timer from a skill. Time on practice tasks counts too.</p>
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Currently learning</h3></div>
          {active.map((i) => <ItemLine key={i.id} i={i} onOpen={() => setEditing(i)} />)}
          {!active.length && <div className="faint mod-links-empty">Nothing in progress. Start something from your library.</div>}
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Up next</h3><button className="home-more" onClick={() => navigate({ kind: "learning", view: "library" })}>Library</button></div>
          {queued.map((i) => <ItemLine key={i.id} i={i} onOpen={() => setEditing(i)} />)}
          {!queued.length && <div className="faint mod-links-empty">Your reading list is empty.</div>}
        </section>
      </div>
      <LearningItemDialog item={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function SkillLine({ s, minutes }: { s: Skill; minutes: number }) {
  return (
    <button className="mod-skill-line" onClick={() => navigate({ kind: "skill", id: s.id })}>
      <span className="tag-dot" style={{ background: s.color }} />
      <span className="truncate mod-skill-name">{s.name}</span>
      <LevelDots level={s.level} target={s.targetLevel} color={s.color} label={s.name} />
      <span className="faint tabular mod-skill-min">{minutes ? hoursLabel(minutes * 60_000) : ""}</span>
    </button>
  );
}

function ItemLine({ i, onOpen }: { i: LearningItem; onOpen: () => void }) {
  const Icon = KIND_ICON[i.kind];
  const ratio = itemRatio(i);
  return (
    <button className="mod-item-line" onClick={onOpen}>
      <Icon size={14} strokeWidth={1.75} className="faint" />
      <span className="truncate">{i.title}{i.author && <span className="faint"> · {i.author}</span>}</span>
      {ratio !== null && <ProgressBar ratio={ratio} />}
      <span className="faint tabular">{i.total ? `${i.progress}/${i.total}` : ""}</span>
    </button>
  );
}

// ---- Skills list ------------------------------------------------------------------

function SkillsList({ composing, onCloseComposer }: { composing: boolean; onCloseComposer: () => void }) {
  const { skills, index } = useLearning();
  const [showArchived, setShowArchived] = useState(false);
  const running = runningEntry();
  const groups = SKILL_KINDS.map((k) => ({
    ...k,
    list: prioritiseSkills([...skills.values()].filter((s) => !s.deletedAt && s.kind === k.id && !!s.archivedAt === showArchived)),
  }));
  const empty = groups.every((g) => !g.list.length);
  return (
    <div className="mod-table" role="table" aria-label="Skills and interests" data-kind="skills">
      {composing && <NewSkill onClose={onCloseComposer} />}
      {empty && !composing ? (
        <EmptyState icon={GraduationCap} title={showArchived ? "No archived skills" : "No skills or interests yet"}>
          Press <Kbd keys="c" /> to add a skill, an interest or a research topic.
        </EmptyState>
      ) : (
        <div className="mod-row mod-head" role="row">
          <span role="columnheader">Name</span>
          <span role="columnheader">Level → target</span>
          <span role="columnheader">Priority</span>
          <span role="columnheader">Roadmap</span>
          <span role="columnheader">Study</span>
        </div>
      )}
      {groups.map((g) => g.list.length > 0 && (
        <div key={g.id} role="rowgroup">
          <div className="list-group-head projects-group">{g.plural}<span className="faint tabular">{g.list.length}</span></div>
          {g.list.map((s) => {
            const done = s.roadmap.filter((x) => x.done).length;
            const studying = running?.skillId === s.id;
            return (
              <ContextMenu key={s.id} items={[
                { type: "submenu", label: "Priority", items: ([1, 2, 3] as const).map((p) => ({ label: PRIORITY_LABEL[p], checked: s.priority === p, onSelect: () => patchRecord("skills", s.id, { priority: p }, "Set priority") })) },
                { label: studying ? "Stop studying" : "Start a study session", icon: Timer, onSelect: () => (studying ? stopTimer() : startTimer({ skillId: s.id, note: `Study: ${s.name}` })) },
                { label: s.archivedAt ? "Unarchive" : "Archive", onSelect: () => patchRecord("skills", s.id, { archivedAt: s.archivedAt ? null : Date.now() }, s.archivedAt ? "Unarchive" : "Archive") },
                { type: "separator" },
                { label: "Delete", danger: true, onSelect: () => softDelete("skills", [s.id], "Delete skill") },
              ]}>
                <div role="row" className="mod-row" onClick={(e) => navigate({ kind: "skill", id: s.id }, { newTab: e.metaKey || e.ctrlKey })}>
                  <span className="mod-name"><span className="tag-dot" style={{ background: s.color }} /><span className="truncate">{s.name}</span>{studying && <span className="chip" data-tone="accent">Studying</span>}</span>
                  <span><LevelDots level={s.level} target={s.targetLevel} color={s.color} label={s.name} onSet={(n) => setSkillLevel(s.id, n)} /></span>
                  <span className="faint">{PRIORITY_LABEL[s.priority]}</span>
                  <span className="projects-progress">{s.roadmap.length ? <><ProgressBar ratio={done / s.roadmap.length} color={s.color} /><span className="faint tabular">{done}/{s.roadmap.length}</span></> : <span className="faint">—</span>}</span>
                  <span className="faint tabular">{hoursLabel((index.minutesOf.get(s.id) ?? 0) * 60_000)}</span>
                </div>
              </ContextMenu>
            );
          })}
        </div>
      ))}
      <button className="home-more mod-archived-toggle" onClick={() => setShowArchived((x) => !x)}>{showArchived ? "Show active" : "Show archived"}</button>
    </div>
  );
}

function NewSkill({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<SkillKind>("skill");
  return (
    <div className="composer">
      <GraduationCap size={15} strokeWidth={1.75} className="faint" />
      <input autoFocus className="composer-input" placeholder={kind === "topic" ? "Research topic" : kind === "interest" ? "Interest" : "Skill, e.g. Spanish, Public speaking, Rust"} aria-label="New skill name" value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) (createSkill({ name, kind }), setName(""));
          if (e.key === "Escape") onClose();
        }}
        onBlur={(e) => !name.trim() && !e.relatedTarget?.closest(".menu, .composer") && onClose()} />
      <DropdownMenu align="end" trigger={<button className="prop-btn">{SKILL_KINDS.find((k) => k.id === kind)!.label}</button>}
        items={SKILL_KINDS.map((k) => ({ label: k.label, checked: k.id === kind, onSelect: () => setKind(k.id) }))} />
      <span className="composer-hint"><Kbd keys="enter" /> add</span>
    </div>
  );
}

// ---- Library ---------------------------------------------------------------------

function LibraryList({ composing, onCloseComposer }: { composing: boolean; onCloseComposer: () => void }) {
  const { items, skills } = useLearning();
  const [status, setStatus] = useState<LearningStatus | "all">("all");
  const [kind, setKind] = useState<LearningKind | "all">("all");
  const [editing, setEditing] = useState<LearningItem | null>(null);
  const list = [...items.values()]
    .filter((i) => !i.deletedAt && (status === "all" || i.status === status) && (kind === "all" || i.kind === kind))
    .sort((a, b) => LEARNING_STATUSES.findIndex((s) => s.id === a.status) - LEARNING_STATUSES.findIndex((s) => s.id === b.status) || b.updatedAt - a.updatedAt);
  return (
    <div className="mod-table" role="table" aria-label="Library" data-kind="library">
      <div className="mod-filters">
        <div className="segmented" role="group" aria-label="Status">
          <button type="button" aria-pressed={status === "all"} onClick={() => setStatus("all")}>All</button>
          {LEARNING_STATUSES.map((s) => <button key={s.id} type="button" aria-pressed={status === s.id} onClick={() => setStatus(s.id)}>{s.label}</button>)}
        </div>
        <DropdownMenu trigger={<button className="prop-btn">{kind === "all" ? "All types" : learningKind(kind).label}</button>}
          items={[{ label: "All types", checked: kind === "all", onSelect: () => setKind("all") }, ...LEARNING_KINDS.map((k) => ({ label: k.label, checked: kind === k.id, onSelect: () => setKind(k.id) }))]} />
      </div>
      {composing && <NewItem onClose={onCloseComposer} defaultKind={kind === "all" ? "book" : kind} />}
      {!list.length && !composing ? (
        <EmptyState icon={Library} title="Nothing here yet">Add books, courses, articles, videos, podcasts and papers. Press <Kbd keys="c" /> to add one.</EmptyState>
      ) : (
        <div className="mod-row mod-head" role="row">
          <span role="columnheader">Title</span>
          <span role="columnheader">Status</span>
          <span role="columnheader">Progress</span>
          <span role="columnheader">Skills</span>
          <span role="columnheader">Rating</span>
        </div>
      )}
      {list.map((i) => {
        const Icon = KIND_ICON[i.kind];
        const ratio = itemRatio(i);
        return (
          <ContextMenu key={i.id} items={[
            ...LEARNING_STATUSES.map((s) => ({ label: s.label, checked: i.status === s.id, onSelect: () => setLearningStatus(i.id, s.id) })),
            { type: "separator" as const },
            { label: "Delete", danger: true, onSelect: () => softDelete("learningItems", [i.id], "Delete item") },
          ]}>
            <div role="row" className="mod-row" onClick={() => setEditing(i)}>
              <span className="mod-name"><Icon size={14} strokeWidth={1.75} className="faint" /><span className="truncate">{i.title}</span>{i.author && <span className="faint truncate">{i.author}</span>}</span>
              <span onClick={(e) => e.stopPropagation()}>
                <DropdownMenu trigger={<button className="prop-btn">{learningStatusLabel(i.status)}</button>}
                  items={LEARNING_STATUSES.map((s) => ({ label: s.label, checked: i.status === s.id, onSelect: () => setLearningStatus(i.id, s.id) }))} />
              </span>
              <span className="projects-progress">{ratio !== null ? <><ProgressBar ratio={ratio} /><span className="faint tabular">{i.total ? `${i.progress}/${i.total}` : `${Math.round(ratio * 100)}%`}</span></> : <span className="faint">—</span>}</span>
              <span className="faint truncate">{i.skillIds.map((id) => skills.get(id)?.name).filter(Boolean).join(", ") || "—"}</span>
              <span className="faint tabular">{i.rating ? "★".repeat(i.rating) : ""}</span>
            </div>
          </ContextMenu>
        );
      })}
      <LearningItemDialog item={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

export function NewItem({ onClose, defaultKind = "book", skillId }: { onClose: () => void; defaultKind?: LearningKind; skillId?: Id }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<LearningKind>(defaultKind);
  const Icon = KIND_ICON[kind];
  return (
    <div className="composer">
      <Icon size={15} strokeWidth={1.75} className="faint" />
      <input autoFocus className="composer-input" placeholder={`${learningKind(kind).label} title`} aria-label="New library item title" value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && title.trim()) {
            // "Title — Author" or "Title by Author" splits into both fields.
            const m = /^(.*?)\s+(?:—|-|by)\s+(.+)$/i.exec(title.trim());
            createLearningItem({ title: m ? m[1]! : title, author: m ? m[2]! : "", kind, skillIds: skillId ? [skillId] : [] });
            setTitle("");
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={(e) => !title.trim() && !e.relatedTarget?.closest(".menu, .composer") && onClose()} />
      <DropdownMenu align="end" trigger={<button className="prop-btn">{learningKind(kind).label}</button>}
        items={LEARNING_KINDS.map((k) => ({ label: k.label, checked: k.id === kind, onSelect: () => setKind(k.id) }))} />
      <span className="composer-hint"><Kbd keys="enter" /> add</span>
    </div>
  );
}
