import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Lock, LockOpen, TextQuote } from "lucide-react";
import { Button } from "@/design/ui";
import { patchRecord, reviewSummary, useData } from "@/data/store";
import { ENERGY_LABELS, isReview, kindLabel, MOOD_LABELS, periodOf } from "@/domain/journal";
import { reviewToDoc, type ReviewSummary } from "@/domain/review";
import { formatDuration } from "@/domain/calendar";
import type { DocNode, Page } from "@/domain/types";
import { forgetRecent, navigate } from "@/state/ui";
import { ProgressBar } from "../projects/projectUi";

/** 1–5 scale as five small buttons. Clicking the current value clears it. */
export function Scale({ label, value, labels, onChange }: { label: string; value: number | null | undefined; labels: string[]; onChange: (v: number | null) => void }) {
  return (
    <span className="scale" role="radiogroup" aria-label={label}>
      <span className="scale-label faint">{label}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          role="radio"
          aria-checked={value === n}
          aria-label={`${label}: ${labels[n]}`}
          title={labels[n]}
          className="scale-dot"
          data-on={(value ?? 0) >= n || undefined}
          onClick={() => onChange(value === n ? null : n)}
        />
      ))}
      <span className="scale-value faint">{value ? labels[value] : ""}</span>
    </span>
  );
}

/** Mood, energy and privacy for journal entries and daily notes; the live summary for reviews. */
export function JournalBar({ page, onInsert }: { page: Page; onInsert: (nodes: DocNode[]) => void }) {
  const review = isReview(page.journalKind);
  return (
    <div className="journal-bar">
      <div className="journal-bar-row">
        {page.journalKind && <span className="chip">{kindLabel(page.journalKind)}</span>}
        {!review && (
          <>
            <Scale label="Mood" value={page.mood} labels={MOOD_LABELS} onChange={(mood) => patchRecord("pages", page.id, { mood }, "Set mood")} />
            <Scale label="Energy" value={page.energy} labels={ENERGY_LABELS} onChange={(energy) => patchRecord("pages", page.id, { energy }, "Set energy")} />
          </>
        )}
        <button
          className="prop-btn journal-private"
          aria-pressed={!!page.private}
          onClick={() => {
            patchRecord("pages", page.id, { private: !page.private }, page.private ? "Make entry visible" : "Make entry private");
            if (!page.private) forgetRecent({ kind: "page", id: page.id });
          }}
          title="Private entries are hidden from search, the palette, recents and Home. They are not encrypted."
        >
          {page.private ? <Lock strokeWidth={1.75} /> : <LockOpen strokeWidth={1.75} />}
          {page.private ? "Private" : "Not private"}
        </button>
      </div>
      {review && page.journalKind && page.journalDate && <ReviewPanel page={page} onInsert={onInsert} />}
    </div>
  );
}

function useReview(from: string, to: string): ReviewSummary {
  const v = useData((s) => s.versions);
  return useMemo(() => reviewSummary(from, to), [from, to, v.tasks, v.projects, v.habits, v.habitLogs, v.timeEntries, v.goals, v.milestones, v.pages, v.transactions, v.interactions, v.learningItems]); // eslint-disable-line react-hooks/exhaustive-deps
}

function ReviewPanel({ page, onInsert }: { page: Page; onInsert: (nodes: DocNode[]) => void }) {
  const { from, to } = periodOf(page.journalKind!, page.journalDate!);
  const s = useReview(from, to);
  const [open, setOpen] = useState(true);
  const maxMs = Math.max(1, ...s.time.map((t) => t.ms));
  return (
    <section className="review-panel" aria-label="Period summary">
      <div className="review-head">
        <button className="review-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          What happened · {from} – {to}
        </button>
        <Button size="sm" variant="ghost" onClick={() => onInsert(reviewToDoc(s))} title="Add a text copy of this summary to the end of the review">
          <TextQuote strokeWidth={1.75} /> Insert summary
        </Button>
      </div>
      {open && (
        <div className="review-grid">
          <div className="review-stat"><span className="tabular">{s.completedTasks.length}</span><span className="faint">tasks done</span></div>
          <div className="review-stat"><span className="tabular">{s.milestones.length}</span><span className="faint">milestones</span></div>
          <div className="review-stat"><span className="tabular">{s.totalMs ? formatDuration(s.totalMs) : "0m"}</span><span className="faint">tracked</span></div>
          <div className="review-stat"><span className="tabular">{s.mood ? s.mood.toFixed(1) : "—"}</span><span className="faint">avg mood</span></div>

          {s.completedTasks.length > 0 && (
            <div className="review-block">
              <h4>Completed</h4>
              <ul>{s.completedTasks.slice(0, 12).map((t) => <li key={t.id} className="truncate">{t.title || "Untitled task"}</li>)}</ul>
              {s.completedTasks.length > 12 && <div className="faint">+{s.completedTasks.length - 12} more</div>}
            </div>
          )}
          {s.projects.length > 0 && (
            <div className="review-block">
              <h4>Projects</h4>
              {s.projects.slice(0, 8).map((p) => (
                <button key={p.project.id} className="review-line" onClick={() => navigate({ kind: "project", id: p.project.id })}>
                  <span className="tag-dot" style={{ background: p.project.color }} />
                  <span className="truncate grow">{p.project.name}</span>
                  <span className="faint tabular">+{p.completed}</span>
                  <span className="review-bar"><ProgressBar ratio={p.ratio} color={p.project.color} /></span>
                </button>
              ))}
            </div>
          )}
          {s.habits.length > 0 && (
            <div className="review-block">
              <h4>Habits</h4>
              {s.habits.map((h) => (
                <button key={h.habit.id} className="review-line" onClick={() => navigate({ kind: "habit", id: h.habit.id })}>
                  <span className="tag-dot" style={{ background: h.habit.color }} />
                  <span className="truncate grow">{h.habit.name}</span>
                  <span className="faint tabular">{h.met}/{h.expected}</span>
                  <span className="review-bar"><ProgressBar ratio={Math.min(1, h.met / Math.max(1, h.expected))} color={h.habit.color} /></span>
                </button>
              ))}
            </div>
          )}
          {s.time.length > 0 && (
            <div className="review-block">
              <h4>Time</h4>
              {s.time.slice(0, 8).map((t) => (
                <div key={t.id ?? "none"} className="review-line">
                  <span className="tag-dot" style={{ background: t.color ?? "var(--fg-faint)" }} />
                  <span className="truncate grow">{t.label}</span>
                  <span className="faint tabular">{formatDuration(t.ms)}</span>
                  <span className="review-bar"><ProgressBar ratio={t.ms / maxMs} color={t.color ?? undefined} /></span>
                </div>
              ))}
            </div>
          )}
          {s.goals.length > 0 && (
            <div className="review-block">
              <h4>Goals</h4>
              {s.goals.slice(0, 8).map((g) => (
                <button key={g.goal.id} className="review-line" onClick={() => navigate({ kind: "goal", id: g.goal.id })}>
                  <span className="tag-dot" style={{ background: g.goal.color }} />
                  <span className="truncate grow">{g.goal.name}</span>
                  {g.checkIns.length > 0 && <span className="faint">{g.checkIns.length} check-in{g.checkIns.length === 1 ? "" : "s"}</span>}
                  <span className="faint tabular">{g.ratio === null ? "—" : `${Math.round(g.ratio * 100)}%`}</span>
                </button>
              ))}
            </div>
          )}
          {(s.learning?.studyMs || s.learning?.finished.length || s.money || s.people?.interactions) ? (
            <div className="review-block">
              <h4>Learning, money and people</h4>
              {s.learning && (s.learning.studyMs > 0 || s.learning.finished.length > 0) && (
                <button className="review-line" onClick={() => navigate({ kind: "learning" })}>
                  <span className="truncate grow">{formatDuration(s.learning.studyMs)} studied{s.learning.finished.length ? ` · finished ${s.learning.finished.slice(0, 3).join(", ")}` : ""}</span>
                </button>
              )}
              {s.money && (
                <button className="review-line" onClick={() => navigate({ kind: "finance" })}>
                  <span className="truncate grow">{s.money.formatted.income} in · {s.money.formatted.spending} out</span>
                </button>
              )}
              {s.people && s.people.interactions > 0 && (
                <button className="review-line" onClick={() => navigate({ kind: "people" })}>
                  <span className="truncate grow">{s.people.interactions} conversation{s.people.interactions === 1 ? "" : "s"}{s.people.names.length ? ` with ${s.people.names.slice(0, 4).join(", ")}` : ""}</span>
                </button>
              )}
            </div>
          ) : null}
          {!s.completedTasks.length && !s.habits.length && !s.time.length && !s.goals.length && (
            <div className="faint review-empty">Nothing recorded for this period yet. Completed tasks, habits, tracked time and goal check-ins appear here.</div>
          )}
        </div>
      )}
    </section>
  );
}
