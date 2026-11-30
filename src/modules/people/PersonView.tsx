import { useState } from "react";
import { Building2, FileText, Handshake, Mail, MoreHorizontal, Phone, Plus, Star, Trash2, User, X } from "lucide-react";
import { Button, DropdownMenu, EmptyState, IconButton } from "@/design/ui";
import {
  createFollowUpTask, createPerson, deletePerson, ensureInteractionPage, financeSettings, logInteraction, opportunityToProject, patchRecord, peopleIndex,
  softDelete, useData,
} from "@/data/store";
import { addDays, formatDueDate, today } from "@/domain/dates";
import { followUpState, INTERACTION_KINDS, interactionLabel, nextBirthday, STAGES, stageLabel } from "@/domain/people";
import { formatMoney, parseMoney, toDecimalString } from "@/domain/money";
import type { Interaction, InteractionKind, Person } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { ActivityList } from "@/app/shell/ActivityList";
import { LinksPanel } from "../common/entities";
import { MiniTasks } from "../common/MiniTasks";
import { Field, InlineText } from "../common/ui6";
import { allCategories, Avatar } from "./peopleUi";
import { NewOpportunity, usePeople } from "./PeopleView";
import "../common/modules.css";

export default function PersonView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const { people, index } = usePeople();
  const p = people.get(id);
  if (!p || p.deletedAt) {
    return (
      <>
        <PaneHeader title="Person" />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={User} title="Not found" actions={<Button variant="secondary" onClick={() => navigate({ kind: "people" })}>All people</Button>}>
            It may have been deleted. Deleted people can be restored from the trash.
          </EmptyState>
        </PaneBody>
      </>
    );
  }
  return <PersonPage key={id} p={p} index={index} scrollKey={scrollKey} />;
}

function PersonPage({ p, index, scrollKey }: { p: Person; index: ReturnType<typeof peopleIndex>; scrollKey: string }) {
  const people = useData((s) => s.tables.people);
  const patch = (x: Partial<Person>, label = "Edit contact") => patchRecord("people", p.id, x, label);
  const t = today();
  const org = p.orgId ? people.get(p.orgId) : undefined;
  const orgs = [...people.values()].filter((x) => !x.deletedAt && x.kind === "organisation").sort((a, b) => a.name.localeCompare(b.name));
  const interactions = index.interactionsOf.get(p.id) ?? [];
  const members = index.membersOf.get(p.id) ?? [];
  const opps = index.opportunitiesOf.get(p.id) ?? [];
  const tasks = [...(index.tasksOf.get(p.id) ?? []), ...members.flatMap((m) => index.tasksOf.get(m.id) ?? [])];
  const fu = followUpState(p, t, addDays(t, 7));
  const isOrg = p.kind === "organisation";
  const [addingOpp, setAddingOpp] = useState(false);
  const [customCat, setCustomCat] = useState("");

  return (
    <>
      <PaneHeader
        actions={
          <DropdownMenu
            align="end"
            trigger={<IconButton icon={MoreHorizontal} label="More" tooltip={false} />}
            items={[
              { label: p.starred ? "Unstar" : "Star", icon: Star, onSelect: () => patch({ starred: !p.starred }, p.starred ? "Unstar" : "Star") },
              { label: p.archivedAt ? "Unarchive" : "Archive", onSelect: () => patch({ archivedAt: p.archivedAt ? null : Date.now() }, p.archivedAt ? "Unarchive" : "Archive") },
              { type: "separator" },
              { label: isOrg ? "Delete organisation" : "Delete person", icon: Trash2, danger: true, onSelect: () => {
                deletePerson(p.id);
                toast({ title: `Deleted “${p.name}”`, description: "Restore it from the trash." });
                navigate({ kind: "people", view: isOrg ? "organisations" : "people" });
              } },
            ]}
          />
        }
      />
      <div className="project-head">
        <div className="mod-person-head">
          <Avatar person={p} size="lg" />
          <div className="mod-person-title">
            <InlineText className="project-title" value={p.name} ariaLabel="Name" onSave={(v) => v.trim() && patch({ name: v.trim() }, "Rename")} />
            <div className="project-props faint">
              <span>{isOrg ? "Organisation" : [p.role, org && !org.deletedAt ? org.name : ""].filter(Boolean).join(" at ") || "Person"}</span>
              {p.email && <a className="mod-contact" href={`mailto:${p.email}`}><Mail size={13} /> {p.email}</a>}
              {p.phone && <a className="mod-contact" href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}><Phone size={13} /> {p.phone}</a>}
              {fu && <span className="chip" data-tone={fu === "overdue" ? "danger" : "accent"}>Follow up {formatDueDate(p.followUpDate!, t)}</span>}
            </div>
          </div>
        </div>
      </div>
      <PaneBody scrollKey={scrollKey}>
        <div className="project-overview">
          <div className="goal-main">
            <section className="goal-section">
              <div className="goal-section-head"><h3>Timeline</h3><span className="faint tabular">{interactions.length}</span></div>
              <LogForm personId={p.id} hasFollowUp={!!p.followUpDate} />
              <ol className="mod-timeline">
                {interactions.map((i) => <InteractionRow key={i.id} i={i} selfId={p.id} />)}
                {!interactions.length && <li className="faint mod-links-empty">No meetings, calls or notes yet. Log one above; it becomes the last-contact date.</li>}
              </ol>
            </section>

            <section className="goal-section">
              <div className="goal-section-head"><h3>Follow-ups</h3></div>
              <div className="habit-form">
                <Field label="Follow up on">
                  <span className="habit-form-inline">
                    <input type="date" className="input" value={p.followUpDate ?? ""} aria-label="Follow-up date" onChange={(e) => patch({ followUpDate: e.target.value || null }, "Set follow-up")} />
                    {[["Tomorrow", 1], ["Next week", 7], ["In a month", 30]].map(([l, d]) => (
                      <button key={l} className="prop-btn" onClick={() => patch({ followUpDate: addDays(t, d as number) }, "Set follow-up")}>{l}</button>
                    ))}
                    {p.followUpDate && <button className="prop-btn" onClick={() => patch({ followUpDate: null, followUpNote: "" }, "Clear follow-up")}>Clear</button>}
                  </span>
                </Field>
                <Field label="About">
                  <InlineText value={p.followUpNote} placeholder="What to follow up on" ariaLabel="Follow-up note" onSave={(v) => patch({ followUpNote: v }, "Edit follow-up")} />
                </Field>
              </div>
              <div className="inspector-label" style={{ marginTop: "var(--space-4)" }}>Tasks</div>
              <MiniTasks tasks={tasks} placeholder={`Add a task for ${p.name}`} onAdd={(title) => createFollowUpTask(p.id, title, null)} empty="No open tasks." />
            </section>

            <section className="goal-section">
              <div className="goal-section-head">
                <h3>Opportunities</h3>
                <button className="home-more" onClick={() => setAddingOpp(true)}><Plus size={12} /> Add</button>
              </div>
              {addingOpp && <NewOpportunity personId={p.id} onClose={() => setAddingOpp(false)} />}
              {opps.map((o) => (
                <div key={o.id} className="mod-opp-row">
                  <Handshake size={14} className="faint" />
                  <InlineText className="mod-inline" value={o.name} ariaLabel="Opportunity name" onSave={(v) => v.trim() && patchRecord("opportunities", o.id, { name: v.trim() }, "Rename opportunity")} />
                  <DropdownMenu trigger={<button className="prop-btn">{stageLabel(o.stage)}</button>} items={STAGES.map((s) => ({ label: s.label, checked: s.id === o.stage, onSelect: () => patchRecord("opportunities", o.id, { stage: s.id }, `Move to ${s.label}`) }))} />
                  <input className="input tabular mod-money-input" defaultValue={o.value ? toDecimalString(o.value, o.currency) : ""} key={`${o.id}:${o.value}`} placeholder={`Value (${o.currency})`} aria-label="Opportunity value"
                    onBlur={(e) => {
                      const v = e.target.value.trim() ? parseMoney(e.target.value, o.currency) : 0;
                      if (v !== null && v !== o.value) patchRecord("opportunities", o.id, { value: v }, "Set value");
                    }} />
                  <input type="date" className="input" value={o.expectedClose ?? ""} aria-label="Expected close" onChange={(e) => patchRecord("opportunities", o.id, { expectedClose: e.target.value || null }, "Set close date")} />
                  <button className="prop-btn" onClick={() => {
                    const pr = opportunityToProject(o.id);
                    if (pr) navigate({ kind: "project", id: pr.id });
                  }}>{o.projectId ? "Open project" : "Make project"}</button>
                  <IconButton icon={X} size="sm" label="Delete opportunity" tooltip={false} onClick={() => softDelete("opportunities", [o.id], "Delete opportunity")} />
                </div>
              ))}
              {!opps.length && !addingOpp && <div className="faint mod-links-empty">No opportunities. Won deals can become projects in one click.</div>}
              {opps.length > 0 && <div className="faint mod-hint">Open value: {formatMoney(opps.filter((o) => o.stage !== "won" && o.stage !== "lost").reduce((s, o) => s + (o.currency === financeSettings().baseCurrency ? o.value : 0), 0), financeSettings().baseCurrency)}</div>}
            </section>

            {isOrg && (
              <section className="goal-section">
                <div className="goal-section-head"><h3>People</h3><span className="faint tabular">{members.length}</span></div>
                {members.map((m) => (
                  <button key={m.id} className="mod-member" onClick={() => navigate({ kind: "person", id: m.id })}>
                    <Avatar person={m} /> <span className="truncate">{m.name}</span> <span className="faint truncate">{m.role}</span>
                  </button>
                ))}
                <AddMember orgId={p.id} />
              </section>
            )}

            <section className="goal-section">
              <div className="goal-section-head"><h3>Notes</h3></div>
              <InlineText multiline rows={4} value={p.notes} placeholder="How you met, what matters to them, details worth remembering." ariaLabel="Notes" onSave={(v) => patch({ notes: v }, "Edit notes")} />
            </section>
          </div>

          <aside className="project-side">
            <div className="inspector-label">Details</div>
            <div className="mod-details">
              {!isOrg && (
                <label className="mod-detail"><span className="faint">Organisation</span>
                  <DropdownMenu
                    trigger={<button className="prop-btn">{org && !org.deletedAt ? org.name : <span className="placeholder">None</span>}</button>}
                    items={[{ label: "None", checked: !p.orgId, onSelect: () => patch({ orgId: null }, "Clear organisation") }, ...orgs.map((o) => ({ label: o.name, checked: o.id === p.orgId, onSelect: () => patch({ orgId: o.id }, "Set organisation") }))]}
                  />
                </label>
              )}
              {!isOrg && <Detail label="Role" value={p.role} onSave={(v) => patch({ role: v })} />}
              <Detail label="Email" value={p.email} onSave={(v) => patch({ email: v.trim() })} />
              <Detail label="Phone" value={p.phone} onSave={(v) => patch({ phone: v.trim() })} />
              <Detail label="Website" value={p.website} onSave={(v) => patch({ website: v.trim() })} />
              <Detail label="Location" value={p.location} onSave={(v) => patch({ location: v })} />
              {!isOrg && (
                <label className="mod-detail"><span className="faint">Birthday</span>
                  <input type="date" className="input" value={p.birthday ?? ""} aria-label="Birthday" onChange={(e) => patch({ birthday: e.target.value || null }, "Set birthday")} />
                </label>
              )}
              {p.birthday && <div className="faint mod-hint">Next birthday {formatDueDate(nextBirthday(p.birthday, t), t)}</div>}
            </div>
            <div className="inspector-label" style={{ marginTop: "var(--space-5)" }}>Categories</div>
            <div className="mod-chips mod-chips-wrap">
              {allCategories().map((c) => (
                <button key={c} className="chip mod-chip-toggle" aria-pressed={p.categories.includes(c)} onClick={() => patch({ categories: p.categories.includes(c) ? p.categories.filter((x) => x !== c) : [...p.categories, c] }, "Edit categories")}>{c}</button>
              ))}
              <input className="mod-chip-input" placeholder="+ Custom" aria-label="Add a custom category" value={customCat} onChange={(e) => setCustomCat(e.target.value)}
                onKeyDown={(e) => {
                  const v = customCat.trim();
                  if (e.key === "Enter" && v && !p.categories.includes(v)) (patch({ categories: [...p.categories, v] }, "Add category"), setCustomCat(""));
                }} />
            </div>
            <div style={{ marginTop: "var(--space-5)" }}>
              <LinksPanel self={{ type: "person", id: p.id }} label="Related" hint="Link projects, pages, skills or resources related to them." />
            </div>
            <div className="inspector-label" style={{ marginTop: "var(--space-5)" }}>Changes</div>
            <ActivityList entityId={p.id} updatedAt={p.updatedAt} />
          </aside>
        </div>
      </PaneBody>
    </>
  );
}

function Detail({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  return (
    <label className="mod-detail"><span className="faint">{label}</span>
      <InlineText className="mod-inline" value={value} placeholder="—" ariaLabel={label} onSave={onSave} />
    </label>
  );
}

function LogForm({ personId, hasFollowUp }: { personId: string; hasFollowUp: boolean }) {
  const [kind, setKind] = useState<InteractionKind>("meeting");
  const [date, setDate] = useState(today());
  const [summary, setSummary] = useState("");
  const [clear, setClear] = useState(true);
  const submit = () => {
    if (!summary.trim()) return;
    logInteraction({ personIds: [personId], kind, date, summary: summary.trim() }, { clearFollowUp: hasFollowUp && clear });
    setSummary("");
  };
  return (
    <div className="mod-logform">
      <div className="segmented" role="group" aria-label="Kind">
        {INTERACTION_KINDS.map((k) => <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}
      </div>
      <div className="mod-logform-row">
        <input className="input mod-logform-text" placeholder={kind === "note" ? "Write a note" : `What was the ${interactionLabel(kind).toLowerCase()} about?`} aria-label="What happened" value={summary} onChange={(e) => setSummary(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
        <input type="date" className="input" value={date} aria-label="Date" onChange={(e) => setDate(e.target.value || today())} />
        <Button size="sm" variant="primary" onClick={submit} disabled={!summary.trim()}>Log</Button>
      </div>
      {hasFollowUp && <label className="mod-check faint"><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Clear the follow-up date</label>}
    </div>
  );
}

function InteractionRow({ i, selfId }: { i: Interaction; selfId: string }) {
  const people = useData((s) => s.tables.people);
  const page = useData((s) => (i.pageId ? s.tables.pages.get(i.pageId) : undefined));
  const others = i.personIds.filter((x) => x !== selfId).map((x) => people.get(x)).filter(Boolean) as Person[];
  return (
    <li className="mod-interaction" data-kind={i.kind}>
      <span className="mod-interaction-dot" aria-hidden />
      <div className="mod-interaction-body">
        <div className="mod-interaction-head">
          <span className="chip">{interactionLabel(i.kind)}</span>
          <span className="faint tabular">{formatDueDate(i.date)}</span>
          {others.length > 0 && <span className="faint truncate">with {others.map((o) => o.name).join(", ")}</span>}
          <span className="mod-interaction-actions">
            {page && !page.deletedAt ? (
              <button className="home-more" onClick={() => navigate({ kind: "page", id: page.id })}><FileText size={12} /> Notes</button>
            ) : (
              <button className="home-more" onClick={() => {
                const pg = ensureInteractionPage(i.id);
                if (pg) navigate({ kind: "page", id: pg.id });
              }}><FileText size={12} /> Write notes</button>
            )}
            <IconButton icon={X} size="sm" label="Delete entry" tooltip={false} onClick={() => softDelete("interactions" as never, [i.id], "Delete entry")} />
          </span>
        </div>
        <InlineText className="mod-inline mod-interaction-text" value={i.summary} ariaLabel={`Edit ${interactionLabel(i.kind).toLowerCase()} on ${i.date}`} onSave={(v) => patchRecord("interactions", i.id, { summary: v }, "Edit entry")} />
      </div>
    </li>
  );
}

function AddMember({ orgId }: { orgId: string }) {
  const [name, setName] = useState("");
  return (
    <div className="mod-task-add">
      <Building2 size={14} className="faint" />
      <input className="composer-input" placeholder="Add a person to this organisation" aria-label="Add a person to this organisation" value={name} onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) (createPerson({ name, orgId }), setName(""));
        }} />
    </div>
  );
}
