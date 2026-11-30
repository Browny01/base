import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, SlidersHorizontal } from "lucide-react";
import { Button, Dialog, DropdownMenu, IconButton, Segmented } from "@/design/ui";
import { financeIndex, financeSettings, goalIndex, insightsSettings, reviewSummary, setInsightsSettings, useData } from "@/data/store";
import { addDays, today } from "@/domain/dates";
import {
  allocation, ALLOCATION_DIMS, bucketIndex, bucketsFor, clipMs, hoursLabel, periodRange, periodTitle, PERIODS, rangeMs, shiftPeriod, type AllocationDim, type InsightPeriod,
} from "@/domain/insights";
import { convert, formatMoney } from "@/domain/money";
import { isTransfer } from "@/domain/finance";
import { levelLabel } from "@/domain/learning";
import { isTaskOpen } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { ProgressBar } from "../projects/projectUi";
import { Bars, HBars, Stat } from "../common/ui6";
import "../common/modules.css";

const CARDS = [
  { id: "allocation", label: "Time vs priorities" },
  { id: "time", label: "Tracked time" },
  { id: "tasks", label: "Task completion" },
  { id: "workload", label: "Workload" },
  { id: "projects", label: "Project attention" },
  { id: "goals", label: "Goal progress" },
  { id: "habits", label: "Habit consistency" },
  { id: "learning", label: "Learning activity" },
  { id: "finance", label: "Financial trend" },
  { id: "mood", label: "Mood and energy" },
] as const;
type CardId = (typeof CARDS)[number]["id"];

const dateOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function InsightsView({ period, date, scrollKey }: { period: InsightPeriod; date?: string; scrollKey: string }) {
  const t = today();
  const d = date ?? t;
  const tables = useData((s) => s.tables);
  // Recompute when any source table changes.
  const v = useData((s) => [s.versions.tasks, s.versions.timeEntries, s.versions.habitLogs, s.versions.goals, s.versions.transactions, s.versions.pages, s.versions.skills, s.versions.learningItems, s.versions.projects].join(":"));
  useData((s) => s.workspaces);
  const settings = insightsSettings();
  const hidden = new Set(settings.hidden);
  const [dim, setDim] = useState<AllocationDim>("project");
  const [editing, setEditing] = useState(false);

  const range = periodRange(period, d);
  const buckets = useMemo(() => bucketsFor(period, d), [period, d]);
  const go = (p: InsightPeriod, dd?: string) => navigate({ kind: "insights", period: p, date: dd });

  const data = useMemo(() => {
    const now = Date.now();
    const review = reviewSummary(range.from, range.to);
    // Trend over buckets: tracked time, tasks done/created.
    const span = { from: buckets[0]!.from, to: buckets[buckets.length - 1]!.to };
    const { t0, t1 } = rangeMs(span);
    const time = buckets.map(() => 0);
    const learnMin = buckets.map(() => 0);
    for (const e of tables.timeEntries.values()) {
      if (e.deletedAt) continue;
      const ms = clipMs(e, t0, t1, now);
      if (!ms) continue;
      const i = bucketIndex(buckets, dateOf(Math.max(e.start, t0)));
      if (i < 0) continue;
      time[i] = time[i]! + ms;
      if (e.skillId || e.learningId || (e.taskId && tables.tasks.get(e.taskId)?.skillId)) learnMin[i] = learnMin[i]! + ms / 60_000;
    }
    const done = buckets.map(() => 0);
    const created = buckets.map(() => 0);
    let overdue = 0, dueSoon = 0, undated = 0, estimate = 0, open = 0;
    const soon = addDays(t, 7);
    const dueNext = Array.from({ length: 14 }, () => 0);
    for (const task of tables.tasks.values()) {
      if (task.deletedAt) continue;
      if (task.completedAt && task.status === "done") {
        const i = bucketIndex(buckets, dateOf(task.completedAt));
        if (i >= 0) done[i] = done[i]! + 1;
      }
      const ci = bucketIndex(buckets, dateOf(task.createdAt));
      if (ci >= 0) created[ci] = created[ci]! + 1;
      if (!isTaskOpen(task)) continue;
      open++;
      if (!task.dueDate) undated++;
      else if (task.dueDate < t) overdue++;
      else if (task.dueDate <= soon) (dueSoon++, (estimate += task.estimateMin ?? 0));
      if (task.dueDate && task.dueDate >= t) {
        const k = Math.round((new Date(`${task.dueDate}T00:00`).getTime() - new Date(`${t}T00:00`).getTime()) / 86_400_000);
        if (k < 14) dueNext[k]!++;
      }
    }
    // Finance: income and spending per bucket in the base currency.
    const fx = financeSettings();
    const income = buckets.map(() => 0);
    const spending = buckets.map(() => 0);
    for (const tx of financeIndex().all) {
      if (isTransfer(tx) || tx.date < span.from || tx.date > span.to) continue;
      const i = bucketIndex(buckets, tx.date);
      const val = convert(tx.amount, tx.currency, fx.baseCurrency, fx);
      if (i < 0 || val === null) continue;
      if (val >= 0) income[i] = income[i]! + val;
      else spending[i] = spending[i]! - val;
    }
    // Mood/energy per bucket.
    const mood = buckets.map(() => ({ m: 0, mn: 0, e: 0, en: 0 }));
    for (const p of tables.pages.values()) {
      const pd = p.journalDate ?? p.dailyDate;
      if (p.deletedAt || !pd) continue;
      const i = bucketIndex(buckets, pd);
      if (i < 0) continue;
      if (p.mood) (mood[i]!.m += p.mood), mood[i]!.mn++;
      if (p.energy) (mood[i]!.e += p.energy), mood[i]!.en++;
    }
    // Learning: finished items and level changes in the period.
    const { t0: r0, t1: r1 } = rangeMs(range);
    const finished = [...tables.learningItems.values()].filter((i) => !i.deletedAt && i.finishedAt && i.finishedAt >= range.from && i.finishedAt <= range.to);
    const levelUps = [...tables.skills.values()].filter((s) => !s.deletedAt).flatMap((s) => s.history.filter((h) => h.at >= r0 && h.at < r1).map((h) => ({ skill: s, ...h })));
    const alloc = allocation(tables.timeEntries.values(), range, dim, { projects: tables.projects, tasks: tables.tasks, priorities: settings.priorities }, now);
    return { review, time, learnMin, done, created, overdue, dueSoon, undated, estimate, open, dueNext, income, spending, fx, mood, finished, levelUps, alloc };
  }, [v, period, d, dim, settings.priorities]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = (key: string) => {
    const [kind, id] = key.split(":") as [string, string];
    const rec = kind === "project" ? tables.projects.get(id) : kind === "area" ? tables.areas.get(id) : kind === "goal" ? tables.goals.get(id) : tables.skills.get(id);
    return { name: rec?.name ?? "Deleted", color: rec && "color" in rec ? rec.color : undefined };
  };
  const show = (id: CardId) => !hidden.has(id);
  const bl = buckets.map((b) => b.label);
  const r = data.review;
  const gi = goalIndex();

  return (
    <>
      <PaneHeader
        actions={
          <DropdownMenu align="end" trigger={<Button size="sm"><Eye strokeWidth={1.75} /> Cards</Button>}
            items={CARDS.map((c) => ({ label: c.label, checked: show(c.id), onSelect: () => void setInsightsSettings({ hidden: show(c.id) ? [...settings.hidden, c.id] : settings.hidden.filter((x) => x !== c.id) }) }))} />
        }
      />
      <div className="view-toolbar">
        <Segmented<InsightPeriod> label="Period" value={period} onChange={(p) => go(p, date)} options={PERIODS.map((p) => ({ value: p.id, label: p.label }))} />
        <IconButton icon={ChevronLeft} label="Previous period" onClick={() => go(period, shiftPeriod(period, d, -1))} />
        <IconButton icon={ChevronRight} label="Next period" onClick={() => go(period, shiftPeriod(period, d, 1))} />
        <strong className="mod-month">{periodTitle(period, d)}</strong>
        {d !== t && <Button size="sm" onClick={() => go(period)}>Today</Button>}
      </div>
      <PaneBody scrollKey={scrollKey}>
        <div className="mod-page">
          <div className="mod-stats">
            <Stat label="Tracked time" value={hoursLabel(r.totalMs)} />
            <Stat label="Tasks completed" value={r.completedTasks.length} sub={`${r.createdTasks} created`} />
            <Stat label="Milestones" value={r.milestones.length} />
            <Stat label="Habit days met" value={r.habits.length ? `${r.habits.reduce((s, h) => s + h.met, 0)}/${r.habits.reduce((s, h) => s + h.expected, 0)}` : "—"} />
            <Stat label="Journal entries" value={r.entries} sub={r.mood ? `mood ${r.mood.toFixed(1)}/5` : undefined} />
          </div>
          <div className="mod-grid">
            {show("allocation") && (
              <section className="mod-card mod-card-wide">
                <div className="goal-section-head">
                  <h3>Time vs intended priorities</h3>
                  <Segmented<AllocationDim> label="Group by" value={dim} onChange={setDim} options={ALLOCATION_DIMS.map((x) => ({ value: x.id, label: x.label }))} />
                  <button className="home-more" onClick={() => setEditing(true)}><SlidersHorizontal size={12} /> Set priorities</button>
                </div>
                {data.alloc.total ? (
                  <>
                    <HBars ariaLabel="Share of tracked time" format={(n) => `${Math.round(n * 100)}%`}
                      rows={[
                        ...data.alloc.rows.map((row) => {
                          const l = label(row.key);
                          return { key: row.key, label: l.name, value: row.actual, color: l.color, intended: row.intended, right: <>{Math.round(row.actual * 100)}%{row.intended != null && <span className="faint"> / {Math.round(row.intended * 100)}%</span>} <span className="faint">· {hoursLabel(row.ms)}</span></> };
                        }),
                        ...(data.alloc.other ? [{ key: "other", label: <span className="faint">Not linked to a {dim}</span>, value: data.alloc.other / data.alloc.total, right: <span className="faint">{Math.round((data.alloc.other / data.alloc.total) * 100)}% · {hoursLabel(data.alloc.other)}</span> }] : []),
                      ]} />
                    <p className="faint mod-hint">Bars show the share of all tracked time; the tick marks your intended share. Track time with timers, focus sessions and study sessions.</p>
                  </>
                ) : <div className="faint mod-links-empty">No time tracked in this period. Start a timer on a task, a focus session or a study session.</div>}
              </section>
            )}
            {show("time") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Tracked time</h3><span className="faint tabular">{hoursLabel(r.totalMs)}</span></div>
                <Bars maxLabels={8} ariaLabel="Tracked hours" data={bl.map((label, i) => ({ label, values: [data.time[i]! / 3_600_000] }))} series={[{ name: "Hours", color: "var(--accent)" }]} format={(n) => `${n.toFixed(1)} h`} />
              </section>
            )}
            {show("tasks") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Task completion</h3><span className="faint tabular">{r.completedTasks.length} done · {r.createdTasks} new</span></div>
                <Bars maxLabels={8} ariaLabel="Tasks completed and created" data={bl.map((label, i) => ({ label, values: [data.done[i]!, data.created[i]!] }))} series={[{ name: "Completed", color: "var(--success)" }, { name: "Created", color: "var(--fg-faint)" }]} format={(n) => String(n)} />
              </section>
            )}
            {show("workload") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Workload now</h3><span className="faint tabular">{data.open} open</span></div>
                <div className="mod-mini-stats">
                  <span><strong data-tone={data.overdue ? "danger" : undefined}>{data.overdue}</strong> overdue</span>
                  <span><strong>{data.dueSoon}</strong> due in 7 days{data.estimate ? ` (${hoursLabel(data.estimate * 60_000)} estimated)` : ""}</span>
                  <span><strong>{data.undated}</strong> without a date</span>
                </div>
                <Bars maxLabels={8} ariaLabel="Open tasks due over the next 14 days" data={data.dueNext.map((n, i) => ({ label: i === 0 ? "Today" : addDays(t, i).slice(8), values: [n] }))} series={[{ name: "Due", color: "var(--warning)" }]} format={(n) => `${n} tasks`} />
              </section>
            )}
            {show("projects") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Project attention</h3></div>
                {r.time.filter((x) => x.id).length || r.projects.length ? (
                  <HBars ariaLabel="Time per project" format={hoursLabel}
                    rows={[...new Set([...r.time.filter((x) => x.id).map((x) => x.id!), ...r.projects.filter((p) => p.completed).map((p) => p.project.id)])].map((id) => {
                      const tm = r.time.find((x) => x.id === id);
                      const pr = r.projects.find((p) => p.project.id === id);
                      return { key: id, label: tm?.label ?? pr?.project.name ?? "", value: tm?.ms ?? 0, color: tm?.color ?? pr?.project.color ?? undefined, right: <>{hoursLabel(tm?.ms ?? 0)} <span className="faint">· {pr?.completed ?? 0} done</span></> };
                    }).sort((a, b) => b.value - a.value).slice(0, 8)} />
                ) : <div className="faint mod-links-empty">No project time or completed project tasks in this period.</div>}
              </section>
            )}
            {show("goals") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Goal progress</h3></div>
                {r.goals.slice(0, 8).map((g) => (
                  <button key={g.goal.id} className="mod-budget-line mod-link-row" onClick={() => navigate({ kind: "goal", id: g.goal.id })}>
                    <span className="truncate">{g.goal.name}</span>
                    <ProgressBar ratio={gi.progress.get(g.goal.id) ?? 0} color={g.goal.color} />
                    <span className="faint tabular">{g.ratio === null ? "—" : `${Math.round(g.ratio * 100)}%`}{g.checkIns.length ? ` · ${g.checkIns.length} check-in${g.checkIns.length === 1 ? "" : "s"}` : ""}</span>
                  </button>
                ))}
                {!r.goals.length && <div className="faint mod-links-empty">No active goals.</div>}
              </section>
            )}
            {show("habits") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Habit consistency</h3></div>
                {r.habits.length ? (
                  <HBars ariaLabel="Habit days met" format={(n) => `${Math.round(n * 100)}%`}
                    rows={r.habits.map((h) => ({ key: h.habit.id, label: h.habit.name, value: h.expected ? Math.min(1, h.met / h.expected) : 0, color: h.habit.color, right: <>{h.met}/{h.expected} <span className="faint">days</span></> }))} />
                ) : <div className="faint mod-links-empty">No scheduled habits in this period.</div>}
              </section>
            )}
            {show("learning") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Learning activity</h3><span className="faint tabular">{hoursLabel(data.learnMin.reduce((a, b) => a + b, 0) * 60_000)}</span></div>
                <Bars maxLabels={8} ariaLabel="Study minutes" data={bl.map((label, i) => ({ label, values: [Math.round(data.learnMin[i]!)] }))} series={[{ name: "Minutes", color: "var(--accent)" }]} format={(n) => `${n} min`} />
                <div className="mod-mini-stats">
                  <span><strong>{data.finished.length}</strong> finished</span>
                  {data.levelUps.slice(0, 3).map((l) => <span key={`${l.skill.id}:${l.at}`}>{l.skill.name} → {levelLabel(l.level)}</span>)}
                </div>
              </section>
            )}
            {show("finance") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Money in and out</h3>
                  <span className="faint tabular">{formatMoney(data.income.reduce((a, b) => a + b, 0), data.fx.baseCurrency, { compact: true })} in · {formatMoney(data.spending.reduce((a, b) => a + b, 0), data.fx.baseCurrency, { compact: true })} out</span>
                </div>
                <Bars maxLabels={8} ariaLabel="Income and spending" data={bl.map((label, i) => ({ label, values: [data.income[i]!, data.spending[i]!] }))}
                  series={[{ name: "Income", color: "var(--success)" }, { name: "Spending", color: "var(--danger)" }]} format={(n) => formatMoney(n, data.fx.baseCurrency)} />
              </section>
            )}
            {show("mood") && (
              <section className="mod-card">
                <div className="goal-section-head"><h3>Mood and energy</h3><span className="faint tabular">{r.mood ? `mood ${r.mood.toFixed(1)}` : ""}{r.energy ? ` · energy ${r.energy.toFixed(1)}` : ""}</span></div>
                {data.mood.some((m) => m.mn || m.en) ? (
                  <Bars maxLabels={8} ariaLabel="Average mood and energy" data={bl.map((label, i) => ({ label, values: [data.mood[i]!.mn ? data.mood[i]!.m / data.mood[i]!.mn : 0, data.mood[i]!.en ? data.mood[i]!.e / data.mood[i]!.en : 0] }))}
                    series={[{ name: "Mood", color: "var(--mood)" }, { name: "Energy", color: "var(--energy)" }]} format={(n) => (n ? `${n.toFixed(1)}/5` : "—")} />
                ) : <div className="faint mod-links-empty">Rate mood and energy in your journal to see them here.</div>}
              </section>
            )}
          </div>
          <p className="faint mod-hint">Insights only count what you recorded. There are no productivity scores; empty periods mean nothing was tracked, not that nothing happened.</p>
        </div>
      </PaneBody>
      {editing && <PrioritiesDialog dim={dim} onClose={() => setEditing(false)} />}
    </>
  );
}

function PrioritiesDialog({ dim, onClose }: { dim: AllocationDim; onClose: () => void }) {
  const tables = useData((s) => s.tables);
  const settings = insightsSettings();
  const options = (dim === "project" ? [...tables.projects.values()].filter((p) => !p.deletedAt && p.status !== "completed" && p.status !== "cancelled")
    : dim === "area" ? [...tables.areas.values()].filter((a) => !a.deletedAt)
      : dim === "goal" ? [...tables.goals.values()].filter((g) => !g.deletedAt && !g.archivedAt)
        : [...tables.skills.values()].filter((s) => !s.deletedAt && !s.archivedAt)) as Array<{ id: string; name: string; color?: string }>;
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(options.map((o) => [o.id, settings.priorities[`${dim}:${o.id}`]?.toString() ?? ""])));
  const total = Object.values(draft).reduce((s, v) => s + (Number(v) || 0), 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Intended time by ${ALLOCATION_DIMS.find((x) => x.id === dim)!.label.toLowerCase()}`} className="mod-dialog"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => {
          const priorities = Object.fromEntries(Object.entries(settings.priorities).filter(([k]) => !k.startsWith(`${dim}:`)));
          for (const [id, val] of Object.entries(draft)) {
            const n = Number(val);
            if (val.trim() && Number.isFinite(n) && n > 0) priorities[`${dim}:${id}`] = Math.min(100, n);
          }
          void setInsightsSettings({ priorities });
          onClose();
        }}>Save</Button>
      </>}>
      <div className="dialog-body mod-form">
        <p className="faint mod-hint">What share of your tracked time should each get? Leave blank for no intention. Shares don't have to add up to 100%.</p>
        {options.map((o) => (
          <label key={o.id} className="mod-prio-row">
            <span className="truncate">{o.color && <span className="tag-dot" style={{ background: o.color }} />} {o.name}</span>
            <input className="input tabular" type="number" min={0} max={100} value={draft[o.id] ?? ""} aria-label={`Intended percent for ${o.name}`} onChange={(e) => setDraft({ ...draft, [o.id]: e.target.value })} />
            <span className="faint">%</span>
          </label>
        ))}
        {!options.length && <div className="faint">Nothing to set yet.</div>}
        <div className="faint mod-hint" data-tone={total > 100 ? "danger" : undefined}>Total {total}%</div>
      </div>
    </Dialog>
  );
}
