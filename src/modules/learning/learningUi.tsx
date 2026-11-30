import { useState } from "react";
import { BookOpen, FileText, GraduationCap, Headphones, MonitorPlay, Newspaper, ScrollText, Shapes, Star, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button, Dialog, DropdownMenu } from "@/design/ui";
import { ensureLearningPage, patchRecord, setLearningStatus, softDelete, useData } from "@/data/store";
import { LEARNING_KINDS, LEARNING_STATUSES, learningKind, learningStatusLabel, levelLabel } from "@/domain/learning";
import type { LearningItem, LearningKind } from "@/domain/types";
import { navigate } from "@/state/ui";
import { InlineText } from "../common/ui6";

export const KIND_ICON: Record<LearningKind, LucideIcon> = {
  book: BookOpen, course: GraduationCap, article: Newspaper, video: MonitorPlay, podcast: Headphones, paper: ScrollText, other: Shapes,
};

/** Five dots for the current level, with the target outlined. */
export function LevelDots({ level, target, color, onSet, label }: { level: number; target: number; color?: string; onSet?: (n: number) => void; label: string }) {
  return (
    <span className="mod-level" role={onSet ? "radiogroup" : "img"} aria-label={`${label}: ${levelLabel(level)}, target ${levelLabel(target)}`} style={{ "--lvl": color } as React.CSSProperties}>
      {[1, 2, 3, 4, 5].map((n) => {
        const props = { "data-on": n <= level || undefined, "data-target": (n > level && n <= target) || undefined, className: "mod-level-dot" };
        return onSet ? (
          <button key={n} type="button" role="radio" aria-checked={n === level} aria-label={levelLabel(n)} title={levelLabel(n)} {...props} onClick={(e) => (e.stopPropagation(), onSet(n === level ? n - 1 : n))} />
        ) : (
          <span key={n} {...props} />
        );
      })}
    </span>
  );
}

export function Rating({ value, onSet }: { value: number | null; onSet: (n: number | null) => void }) {
  return (
    <span className="mod-rating" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`} data-on={(value ?? 0) >= n || undefined} onClick={() => onSet(value === n ? null : n)}>
          <Star size={13} fill="currentColor" />
        </button>
      ))}
    </span>
  );
}

/** Edit a library item: progress, status, skills, notes. */
export function LearningItemDialog({ item, onClose }: { item: LearningItem | null; onClose: () => void }) {
  const skills = useData((s) => s.tables.skills);
  const live = useData((s) => (item ? s.tables.learningItems.get(item.id) : undefined));
  const [confirm, setConfirm] = useState(false);
  if (!item || !live) return null;
  const i = live;
  const patch = (p: Partial<LearningItem>, label = "Edit item") => patchRecord("learningItems", i.id, p, label);
  const unit = learningKind(i.kind).unit;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={learningKind(i.kind).label} className="mod-dialog"
      footer={<>
        <Button variant="ghost" onClick={() => (confirm ? (softDelete("learningItems", [i.id], "Delete item"), onClose()) : setConfirm(true))}><Trash2 strokeWidth={1.75} /> {confirm ? "Click again to delete" : "Delete"}</Button>
        <Button variant="primary" onClick={onClose}>Done</Button>
      </>}
    >
      <div className="dialog-body mod-form">
        <InlineText className="input mod-form-title" value={i.title} ariaLabel="Title" onSave={(v) => v.trim() && patch({ title: v.trim() }, "Rename")} />
        <div className="mod-form-grid">
          <label className="db-field"><span className="faint">Type</span>
            <select className="input" value={i.kind} aria-label="Type" onChange={(e) => patch({ kind: e.target.value as LearningKind })}>
              {LEARNING_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </label>
          <label className="db-field"><span className="faint">Status</span>
            <select className="input" value={i.status} aria-label="Status" onChange={(e) => setLearningStatus(i.id, e.target.value as LearningItem["status"])}>
              {LEARNING_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label className="db-field"><span className="faint">Author / creator</span><InlineText value={i.author} ariaLabel="Author" onSave={(v) => patch({ author: v })} /></label>
          <label className="db-field"><span className="faint">Link</span><InlineText value={i.url} placeholder="https://" ariaLabel="Link" onSave={(v) => patch({ url: v.trim() })} /></label>
          <label className="db-field"><span className="faint">Progress {unit && `(${unit})`}</span>
            <span className="habit-form-inline">
              <input className="input tabular" style={{ width: 80 }} type="number" min={0} value={i.progress} aria-label="Progress" onChange={(e) => patch({ progress: Math.max(0, Number(e.target.value) || 0) }, "Update progress")} />
              <span className="faint">of</span>
              <input className="input tabular" style={{ width: 80 }} type="number" min={0} value={i.total ?? ""} placeholder="—" aria-label="Total" onChange={(e) => patch({ total: e.target.value ? Math.max(0, Number(e.target.value)) : null }, "Set total")} />
            </span>
          </label>
          <label className="db-field"><span className="faint">Rating</span><Rating value={i.rating} onSet={(n) => patch({ rating: n }, "Rate")} /></label>
        </div>
        <div className="db-field"><span className="faint">Skills and interests</span>
          <DropdownMenu
            trigger={<button className="prop-btn">{i.skillIds.map((id) => skills.get(id)?.name).filter(Boolean).join(", ") || <span className="placeholder">None</span>}</button>}
            items={[...skills.values()].filter((s) => !s.deletedAt).map((s) => ({
              label: s.name, checked: i.skillIds.includes(s.id),
              onSelect: () => patch({ skillIds: i.skillIds.includes(s.id) ? i.skillIds.filter((x) => x !== s.id) : [...i.skillIds, s.id] }, "Link skill"),
            }))}
          />
        </div>
        <label className="db-field"><span className="faint">Notes</span><InlineText multiline rows={3} value={i.notes} placeholder="Key ideas, quotes, what to apply." ariaLabel="Notes" onSave={(v) => patch({ notes: v })} /></label>
        <div>
          <Button size="sm" variant="secondary" onClick={() => {
            const pg = ensureLearningPage("learningItems", i.id);
            if (pg) (onClose(), navigate({ kind: "page", id: pg.id }));
          }}><FileText strokeWidth={1.75} /> {i.pageId ? "Open notes page" : "Start a notes page"}</Button>
          {i.startedAt && <span className="faint mod-hint" style={{ marginLeft: "var(--space-3)" }}>Started {i.startedAt}{i.finishedAt ? ` · finished ${i.finishedAt}` : ""} · {learningStatusLabel(i.status)}</span>}
        </div>
      </div>
    </Dialog>
  );
}
