import { useState } from "react";
import { Check, FileText, GraduationCap, ListChecks, MoreHorizontal, Pause, Play, Plus, Trash2, X } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import {
  createTask, ensureLearningPage, patchRecord, runningEntry, setSkillLevel, softDelete, startTimer, stepToTask, stopTimer, useData,
} from "@/data/store";
import { formatRelativeTime, today } from "@/domain/dates";
import { levelLabel, LEVELS, PRIORITY_LABEL, SKILL_KINDS, itemRatio } from "@/domain/learning";
import { hoursLabel } from "@/domain/insights";
import { newId } from "@/domain/ids";
import type { LearningItem, Skill } from "@/domain/types";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { ActivityList } from "@/app/shell/ActivityList";
import { ProgressBar } from "../projects/projectUi";
import { LinksPanel } from "../common/entities";
import { MiniTasks } from "../common/MiniTasks";
import { Field, InlineText, Stat } from "../common/ui6";
import { KIND_ICON, LearningItemDialog, LevelDots } from "./learningUi";
import { NewItem, useLearning } from "./LearningView";
import "../common/modules.css";

const COLORS = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];

export default function SkillView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const { skills, index } = useLearning();
  const s = skills.get(id);
  if (!s || s.deletedAt) {
    return (
      <>
        <PaneHeader title="Skill" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={GraduationCap} title="Not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "learning", view: "skills" })}>All skills</Button>}>
            It may have been deleted. Restore it from the trash.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  return <SkillPage key={id} s={s} index={index} scrollKey={scrollKey} />;
}

function SkillPage({ s, index, scrollKey }: { s: Skill; index: ReturnType<typeof useLearning>["index"]; scrollKey: string }) {
  const goals = useData((x) => x.tables.goals);
  const projects = useData((x) => x.tables.projects);
  const items = useData((x) => x.tables.learningItems);
  const tasksTable = useData((x) => x.tables.tasks);
  useData((x) => x.versions.timeEntries);
  const patch = (p: Partial<Skill>, label = "Edit skill") => patchRecord("skills", s.id, p, label);
  const [step, setStep] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<LearningItem | null>(null);
  const running = runningEntry();
  const studying = running?.skillId === s.id;
  const minutes = index.minutesOf.get(s.id) ?? 0;
  const linkedItems = index.itemsOf.get(s.id) ?? [];
  const tasks = index.tasksOf.get(s.id) ?? [];
  const goal = s.goalId ? goals.get(s.goalId) : undefined;
  const stepDone = (st: Skill["roadmap"][number]) => st.done || (st.taskId ? tasksTable.get(st.taskId)?.status === "done" : false);
  const done = s.roadmap.filter(stepDone).length;
  const otherItems = [...items.values()].filter((i) => !i.deletedAt && !i.skillIds.includes(s.id));

  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant={studying ? "primary" : "secondary"} onClick={() => (studying ? stopTimer() : startTimer({ skillId: s.id, note: `Study: ${s.name}` }))}>
              {studying ? <Pause strokeWidth={1.75} /> : <Play strokeWidth={1.75} />} {studying ? "Stop studying" : "Study session"}
            </Button>
            <DropdownMenu align="end" trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
              items={[
                { type: "label", label: "Colour" },
                ...COLORS.map((c) => ({ label: c, checked: s.color === c, onSelect: () => patch({ color: c }, "Set colour") })),
                { type: "separator" },
                { label: s.archivedAt ? "Unarchive" : "Archive", onSelect: () => patch({ archivedAt: s.archivedAt ? null : Date.now() }, s.archivedAt ? "Unarchive" : "Archive") },
                { label: "Delete", icon: Trash2, danger: true, onSelect: () => (softDelete("skills", [s.id], "Delete skill"), navigate({ kind: "learning", view: "skills" })) },
              ]} />
          </>
        }
      />
      <div className="project-head">
        <InlineText className="project-title" value={s.name} ariaLabel="Name" onSave={(v) => v.trim() && patch({ name: v.trim() }, "Rename")} />
        <div className="project-props">
          <DropdownMenu trigger={<button className="prop-btn">{SKILL_KINDS.find((k) => k.id === s.kind)!.label}</button>}
            items={SKILL_KINDS.map((k) => ({ label: k.label, checked: k.id === s.kind, onSelect: () => patch({ kind: k.id }, "Change type") }))} />
          <DropdownMenu trigger={<button className="prop-btn">{PRIORITY_LABEL[s.priority]} priority</button>}
            items={([1, 2, 3] as const).map((p) => ({ label: PRIORITY_LABEL[p], checked: s.priority === p, onSelect: () => patch({ priority: p }, "Set priority") }))} />
          <DropdownMenu trigger={<button className="prop-btn">{goal && !goal.deletedAt ? `Goal: ${goal.name}` : <span className="placeholder">No goal</span>}</button>}
            items={[{ label: "None", checked: !s.goalId, onSelect: () => patch({ goalId: null }, "Unlink goal") }, ...[...goals.values()].filter((g) => !g.deletedAt && !g.archivedAt).map((g) => ({ label: g.name, checked: s.goalId === g.id, onSelect: () => patch({ goalId: g.id }, "Link goal") }))]} />
        </div>
        <div className="habit-stats">
          <Stat label="Current level" value={levelLabel(s.level)} />
          <Stat label="Target" value={levelLabel(s.targetLevel)} />
          <Stat label="Roadmap" value={s.roadmap.length ? `${done}/${s.roadmap.length}` : "—"} />
          <Stat label="Study time" value={hoursLabel(minutes * 60_000)} />
          <Stat label="Resources" value={linkedItems.length} />
        </div>
      </div>
      <PaneBody scrollKey={scrollKey}>
        <div className="project-overview">
          <div className="goal-main">
            <section className="goal-section">
              <div className="goal-section-head"><h3>Proficiency</h3></div>
              <div className="habit-form">
                <Field label="Current level"><span className="habit-form-inline"><LevelDots level={s.level} target={s.targetLevel} color={s.color} label="Current level" onSet={(n) => setSkillLevel(s.id, n)} /><span className="faint">{levelLabel(s.level)}</span></span></Field>
                <Field label="Target level">
                  <select className="input" value={s.targetLevel} aria-label="Target level" onChange={(e) => patch({ targetLevel: Number(e.target.value) }, "Set target")}>
                    {LEVELS.map((l, i) => i > 0 && <option key={i} value={i}>{l}</option>)}
                  </select>
                </Field>
              </div>
              {s.history.length > 0 && (
                <ol className="mod-history">
                  {[...s.history].reverse().slice(0, 8).map((h) => (
                    <li key={h.at}><span className="tabular faint">{formatRelativeTime(h.at)}</span> <span>{levelLabel(h.level)}</span>{h.note && <span className="faint"> · {h.note}</span>}</li>
                  ))}
                </ol>
              )}
            </section>

            <section className="goal-section">
              <div className="goal-section-head"><h3>Learning roadmap</h3><span className="faint tabular">{done}/{s.roadmap.length}</span></div>
              <ol className="mod-roadmap">
                {s.roadmap.map((st, i) => {
                  const isDone = stepDone(st);
                  const task = st.taskId ? tasksTable.get(st.taskId) : undefined;
                  return (
                    <li key={st.id} className="mod-step" data-done={isDone || undefined}>
                      <button className="mod-step-check" role="checkbox" aria-checked={isDone} aria-label={`Done: ${st.title}`}
                        onClick={() => patch({ roadmap: s.roadmap.map((x) => (x.id === st.id ? { ...x, done: !isDone } : x)) }, isDone ? "Reopen step" : "Complete step")}>
                        {isDone && <Check size={12} strokeWidth={2.5} />}
                      </button>
                      <span className="faint tabular">{i + 1}</span>
                      <InlineText className="mod-inline" value={st.title} ariaLabel="Step" onSave={(v) => v.trim() && patch({ roadmap: s.roadmap.map((x) => (x.id === st.id ? { ...x, title: v.trim() } : x)) }, "Edit step")} />
                      {task && !task.deletedAt ? <span className="chip" data-tone={task.status === "done" ? "accent" : undefined}>Task{task.dueDate ? ` · ${task.dueDate}` : ""}</span>
                        : !isDone && <button className="home-more" onClick={() => stepToTask(s.id, st.id, today())}><ListChecks size={12} /> Practice task</button>}
                      <IconButton icon={X} size="sm" label={`Remove ${st.title}`} tooltip={false} onClick={() => patch({ roadmap: s.roadmap.filter((x) => x.id !== st.id) }, "Remove step")} />
                    </li>
                  );
                })}
              </ol>
              <div className="mod-task-add">
                <Plus size={14} className="faint" />
                <input className="composer-input" placeholder="Add a step or learning objective" aria-label="New roadmap step" value={step} onChange={(e) => setStep(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && step.trim()) (patch({ roadmap: [...s.roadmap, { id: newId(), title: step.trim(), done: false, taskId: null }] }, "Add step"), setStep(""));
                  }} />
              </div>
            </section>

            <section className="goal-section">
              <div className="goal-section-head"><h3>Practice</h3></div>
              <MiniTasks tasks={tasks} placeholder="Add a practice activity" empty="No open practice tasks. Turn a roadmap step into one, or add one here."
                onAdd={(title) => createTask({ title, skillId: s.id, dueDate: today(), projectId: s.projectIds[0] ?? null })} />
            </section>

            <section className="goal-section">
              <div className="goal-section-head">
                <h3>Resources</h3>
                <button className="home-more" onClick={() => setAdding(true)}><Plus size={12} /> New</button>
                {otherItems.length > 0 && (
                  <DropdownMenu trigger={<button className="home-more">Add from library</button>}
                    items={otherItems.slice(0, 50).map((i) => ({ label: i.title, onSelect: () => patchRecord("learningItems", i.id, { skillIds: [...i.skillIds, s.id] }, "Link to skill") }))} />
                )}
              </div>
              {adding && <NewItem skillId={s.id} onClose={() => setAdding(false)} />}
              {linkedItems.map((i) => {
                const Icon = KIND_ICON[i.kind];
                const r = itemRatio(i);
                return (
                  <button key={i.id} className="mod-item-line" onClick={() => setEditing(i)}>
                    <Icon size={14} strokeWidth={1.75} className="faint" />
                    <span className="truncate">{i.title}{i.author && <span className="faint"> · {i.author}</span>}</span>
                    {r !== null && <ProgressBar ratio={r} color={s.color} />}
                    <span className="faint">{i.status === "done" ? "Finished" : i.status === "active" ? "In progress" : i.status === "queued" ? "Up next" : "Dropped"}</span>
                  </button>
                );
              })}
              {!linkedItems.length && !adding && <div className="faint mod-links-empty">Books, courses and articles for this skill appear here.</div>}
            </section>

            <section className="goal-section">
              <div className="goal-section-head"><h3>Research questions</h3></div>
              <InlineText multiline rows={3} value={s.questions} placeholder="One question per line. What do you want to find out?" ariaLabel="Research questions" onSave={(v) => patch({ questions: v }, "Edit questions")} />
            </section>
            <section className="goal-section">
              <div className="goal-section-head">
                <h3>Notes</h3>
                <button className="home-more" onClick={() => {
                  const pg = ensureLearningPage("skills", s.id);
                  if (pg) navigate({ kind: "page", id: pg.id });
                }}><FileText size={12} /> {s.pageId ? "Open notes page" : "Notes page"}</button>
              </div>
              <InlineText multiline rows={3} value={s.notes} placeholder="Why this matters, how you'll practise, what good looks like." ariaLabel="Notes" onSave={(v) => patch({ notes: v }, "Edit notes")} />
            </section>
          </div>
          <aside className="project-side">
            <div className="inspector-label">Related projects</div>
            <DropdownMenu trigger={<button className="prop-btn mod-full">{s.projectIds.map((pid) => projects.get(pid)?.name).filter(Boolean).join(", ") || <span className="placeholder">None</span>}</button>}
              items={[...projects.values()].filter((p) => !p.deletedAt).map((p) => ({ label: p.name, checked: s.projectIds.includes(p.id), onSelect: () => patch({ projectIds: s.projectIds.includes(p.id) ? s.projectIds.filter((x) => x !== p.id) : [...s.projectIds, p.id] }, "Link project") }))} />
            <div style={{ marginTop: "var(--space-5)" }}>
              <LinksPanel self={{ type: "skill", id: s.id }} label="Linked" hint="Link pages, resources, people or goals." />
            </div>
            <div className="inspector-label" style={{ marginTop: "var(--space-5)" }}>Changes</div>
            <ActivityList entityId={s.id} updatedAt={s.updatedAt} />
          </aside>
        </div>
      </PaneBody>
      <LearningItemDialog item={editing} onClose={() => setEditing(null)} />
    </>
  );
}
