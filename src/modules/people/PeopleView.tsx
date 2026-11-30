import { useCallback, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Building2, CalendarClock, Handshake, Plus, Search, Star, Users } from "lucide-react";
import { Button, ContextMenu, DropdownMenu, EmptyState, Kbd } from "@/design/ui";
import { createOpportunity, createPerson, deletePerson, opportunityToProject, patchRecord, peopleIndex, softDelete, useData } from "@/data/store";
import { addDays, formatDueDate, today } from "@/domain/dates";
import { followUpState, isOpenStage, STAGES, stageLabel } from "@/domain/people";
import { formatMoney, convert } from "@/domain/money";
import { financeSettings } from "@/data/store";
import type { Id, Opportunity, OpportunityStage, Person } from "@/domain/types";
import { navigate, openTab } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import type { PeopleView as View } from "@/app/routes";
import { useNewShortcut } from "../common/ui6";
import { Avatar, categoryMenu } from "./peopleUi";
import "../common/modules.css";

const TABS: Array<{ id: View; label: string }> = [
  { id: "people", label: "People" },
  { id: "organisations", label: "Organisations" },
  { id: "followups", label: "Follow-ups" },
  { id: "pipeline", label: "Pipeline" },
];

export function usePeople() {
  const people = useData((s) => s.tables.people);
  useData((s) => s.versions.people);
  useData((s) => s.versions.interactions);
  useData((s) => s.versions.tasks);
  useData((s) => s.versions.opportunities);
  return { people, index: peopleIndex() };
}

export default function PeopleView({ view, scrollKey }: { view: View; scrollKey: string }) {
  const { people, index } = usePeople();
  const { focused } = usePane();
  const [composing, setComposing] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const t = today();

  const onNew = useCallback(() => setComposing(true), []);
  useNewShortcut(focused, onNew);

  const kind = view === "organisations" ? "organisation" : "person";
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...people.values()].filter((p) => {
      if (p.deletedAt || p.archivedAt) return false;
      if (view === "followups") return !!p.followUpDate;
      if (p.kind !== kind) return false;
      if (category && !p.categories.includes(category)) return false;
      if (q && !`${p.name} ${p.email} ${p.role} ${p.categories.join(" ")} ${p.location}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (view === "followups") return list.sort((a, b) => (a.followUpDate! < b.followUpDate! ? -1 : 1));
    return list.sort((a, b) => Number(b.starred) - Number(a.starred) || a.name.localeCompare(b.name));
  }, [people, index, view, kind, query, category]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of people.values()) if (!p.deletedAt) for (const c of p.categories) set.add(c);
    return [...set].sort();
  }, [people, index]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = useVirtualizer({
    count: view === "pipeline" ? 0 : rows.length,
    getScrollElement: () => bodyRef.current,
    estimateSize: () => 40,
    overscan: 12,
    paddingEnd: 48,
    getItemKey: (i) => rows[i]!.id,
  });

  const orgs = view === "organisations";
  return (
    <>
      <PaneHeader
        actions={
          view === "pipeline" ? (
            <Button size="sm" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> New opportunity <Kbd keys="c" /></Button>
          ) : (
            <Button size="sm" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> {orgs ? "New organisation" : "New person"} <Kbd keys="c" /></Button>
          )
        }
      />
      <div className="view-toolbar" role="tablist" aria-label="People views">
        {TABS.map((tab) => (
          <button key={tab.id} role="tab" aria-selected={view === tab.id} className="view-tab" onClick={() => navigate({ kind: "people", view: tab.id })}>{tab.label}</button>
        ))}
        {(view === "people" || view === "organisations") && (
          <>
            <span className="mod-search">
              <Search size={13} strokeWidth={1.75} />
              <input placeholder="Filter" aria-label="Filter people" value={query} onChange={(e) => setQuery(e.target.value)} />
            </span>
            <DropdownMenu
              trigger={<button className="prop-btn">{category ?? "All categories"}</button>}
              items={[{ label: "All categories", checked: !category, onSelect: () => setCategory(null) }, ...categories.map((c) => ({ label: c, checked: category === c, onSelect: () => setCategory(c) }))]}
            />
          </>
        )}
        <span className="view-count tabular">{view === "pipeline" ? "" : `${rows.length.toLocaleString()}`}</span>
      </div>
      {composing && view !== "pipeline" && <NewPerson kind={view === "organisations" ? "organisation" : "person"} onClose={() => setComposing(false)} />}
      {view === "pipeline" ? (
        <PaneBody scrollKey={scrollKey}>
          <Pipeline composing={composing} onDoneComposing={() => setComposing(false)} />
        </PaneBody>
      ) : (
        <PaneBody scrollKey={scrollKey} bodyRef={bodyRef}>
          {!rows.length ? (
            <EmptyState
              icon={view === "followups" ? CalendarClock : orgs ? Building2 : Users}
              title={view === "followups" ? "No follow-ups scheduled" : query || category ? "No matches" : orgs ? "No organisations yet" : "No people yet"}
              actions={view !== "followups" && !query && !category && <Button variant="secondary" onClick={() => setComposing(true)}><Plus strokeWidth={1.75} /> {orgs ? "Add an organisation" : "Add a person"}</Button>}
            >
              {view === "followups" ? "Set a follow-up date on anyone you want to get back to. They show up here and on Home." : "Keep contacts, clients, leads, mentors and collaborators with notes, meeting history and follow-ups. Everything stays in this workspace."}
            </EmptyState>
          ) : (
            <div className="mod-table" role="table" aria-label={orgs ? "Organisations" : "People"} data-kind={view}>
              <div className="mod-row mod-head" role="row">
                <span role="columnheader">Name</span>
                <span role="columnheader">{orgs ? "People" : view === "followups" ? "Follow up" : "Organisation"}</span>
                <span role="columnheader">{view === "followups" ? "About" : orgs ? "Website" : "Role"}</span>
                <span role="columnheader">Categories</span>
                <span role="columnheader">Last contact</span>
              </div>
              <div className="vrows" style={{ height: v.getTotalSize() }}>
                {v.getVirtualItems().map((vi) => (
                  <PersonRow key={vi.key} p={rows[vi.index]!} start={vi.start} view={view} lastContact={index.lastContact.get(rows[vi.index]!.id) ?? null} members={index.membersOf.get(rows[vi.index]!.id)?.length ?? 0} t={t} />
                ))}
              </div>
            </div>
          )}
        </PaneBody>
      )}
    </>
  );
}

function PersonRow({ p, start, view, lastContact, members, t }: { p: Person; start: number; view: View; lastContact: string | null; members: number; t: string }) {
  const org = useData((s) => (p.orgId ? s.tables.people.get(p.orgId) : undefined));
  const fu = followUpState(p, t, addDays(t, 7));
  return (
    <ContextMenu items={[
      { label: "Open in new tab", onSelect: () => openTab({ kind: "person", id: p.id }) },
      { label: p.starred ? "Unstar" : "Star", icon: Star, onSelect: () => patchRecord("people", p.id, { starred: !p.starred }, p.starred ? "Unstar" : "Star") },
      { type: "submenu", label: "Categories", items: categoryMenu(p) },
      { label: p.followUpDate ? "Clear follow-up" : "Follow up in a week", onSelect: () => patchRecord("people", p.id, { followUpDate: p.followUpDate ? null : addDays(t, 7) }, "Follow-up") },
      { type: "separator" },
      { label: "Archive", onSelect: () => patchRecord("people", p.id, { archivedAt: Date.now() }, "Archive") },
      { label: p.kind === "organisation" ? "Delete organisation" : "Delete person", danger: true, onSelect: () => (deletePerson(p.id), toast({ title: `Deleted “${p.name}”`, description: "Restore it from the trash." })) },
    ]}>
      <div role="row" className="mod-row" style={{ transform: `translateY(${start}px)` }} onClick={(e) => navigate({ kind: "person", id: p.id }, { newTab: e.metaKey || e.ctrlKey })}>
        <span className="mod-name">
          <Avatar person={p} />
          <span className="truncate">{p.name}</span>
          {p.starred && <Star size={12} className="mod-star" fill="currentColor" aria-label="Starred" />}
        </span>
        <span className="truncate faint">
          {view === "followups" ? <span data-tone={fu === "overdue" ? "danger" : undefined} className="tabular">{formatDueDate(p.followUpDate!, t)}</span>
            : p.kind === "organisation" ? (members ? `${members} ${members === 1 ? "person" : "people"}` : "—") : org && !org.deletedAt ? org.name : "—"}
        </span>
        <span className="truncate faint">{view === "followups" ? p.followUpNote || "—" : p.kind === "organisation" ? p.website || "—" : p.role || "—"}</span>
        <span className="mod-chips">{p.categories.slice(0, 3).map((c) => <span key={c} className="chip">{c}</span>)}{p.categories.length > 3 && <span className="faint">+{p.categories.length - 3}</span>}</span>
        <span className="faint tabular">{lastContact ? formatDueDate(lastContact, t) : "—"}</span>
      </div>
    </ContextMenu>
  );
}

function NewPerson({ kind, onClose }: { kind: Person["kind"]; onClose: () => void }) {
  const [name, setName] = useState("");
  return (
    <div className="composer">
      {kind === "organisation" ? <Building2 size={15} strokeWidth={1.75} className="faint" /> : <Users size={15} strokeWidth={1.75} className="faint" />}
      <input
        autoFocus
        className="composer-input"
        placeholder={kind === "organisation" ? "Organisation name" : "Full name"}
        aria-label={kind === "organisation" ? "New organisation name" : "New person name"}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            const p = createPerson({ name, kind });
            if (e.metaKey || e.ctrlKey) setName("");
            else (onClose(), navigate({ kind: "person", id: p.id }));
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !name.trim() && onClose()}
      />
      <span className="composer-hint"><Kbd keys="enter" /> create and open</span>
    </div>
  );
}

// ---- Pipeline ------------------------------------------------------------------

function Pipeline({ composing, onDoneComposing }: { composing: boolean; onDoneComposing: () => void }) {
  const opps = useData((s) => s.tables.opportunities);
  const people = useData((s) => s.tables.people);
  const ov = useData((s) => s.versions.opportunities);
  const [dragging, setDragging] = useState<Id | null>(null);
  const fx = financeSettings();
  const byStage = useMemo(() => {
    const m = new Map<OpportunityStage, Opportunity[]>(STAGES.map((s) => [s.id, []]));
    for (const o of opps.values()) if (!o.deletedAt) m.get(o.stage)?.push(o);
    for (const l of m.values()) l.sort((a, b) => a.sortKey - b.sortKey);
    return m;
  }, [opps, ov]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (list: Opportunity[]) => list.reduce((s, o) => s + (convert(o.value, o.currency, fx.baseCurrency, fx) ?? 0), 0);
  const open = STAGES.filter((s) => s.open).flatMap((s) => byStage.get(s.id)!);
  return (
    <div className="mod-pipeline-wrap">
      <div className="mod-pipeline-summary faint">
        {open.length} open · {formatMoney(total(open), fx.baseCurrency)} in the pipeline · won {formatMoney(total(byStage.get("won")!), fx.baseCurrency)}
      </div>
      {composing && <NewOpportunity onClose={onDoneComposing} />}
      <div className="mod-pipeline" role="list" aria-label="Pipeline">
        {STAGES.map((s) => {
          const list = byStage.get(s.id)!;
          return (
            <section
              key={s.id}
              className="mod-stage"
              aria-label={s.label}
              onDragOver={(e) => dragging && (e.preventDefault(), (e.dataTransfer.dropEffect = "move"))}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/opportunity") || dragging;
                if (id && opps.get(id)?.stage !== s.id) patchRecord("opportunities", id, { stage: s.id, sortKey: Date.now() }, `Move to ${s.label}`);
                setDragging(null);
              }}
            >
              <header className="mod-stage-head">
                <span>{s.label}</span>
                <span className="faint tabular">{list.length}</span>
                <span className="faint tabular mod-stage-sum">{list.length ? formatMoney(total(list), fx.baseCurrency, { compact: true }) : ""}</span>
              </header>
              {list.map((o) => {
                const who = (o.orgId && people.get(o.orgId)) || (o.personId && people.get(o.personId)) || undefined;
                return (
                  <ContextMenu key={o.id} items={[
                    { type: "submenu", label: "Stage", items: STAGES.map((x) => ({ label: x.label, checked: x.id === o.stage, onSelect: () => patchRecord("opportunities", o.id, { stage: x.id }, `Move to ${x.label}`) })) },
                    { label: o.projectId ? "Open project" : "Turn into project", icon: Handshake, onSelect: () => {
                      const p = opportunityToProject(o.id);
                      if (p) navigate({ kind: "project", id: p.id });
                    } },
                    { type: "separator" },
                    { label: "Delete opportunity", danger: true, onSelect: () => softDelete("opportunities", [o.id], "Delete opportunity") },
                  ]}>
                    <article
                      role="listitem"
                      className="mod-opp"
                      draggable
                      data-closed={!isOpenStage(o.stage) || undefined}
                      onDragStart={(e) => (e.dataTransfer.setData("text/opportunity", o.id), setDragging(o.id))}
                      onDragEnd={() => setDragging(null)}
                      onClick={() => who && navigate({ kind: "person", id: who.id })}
                    >
                      <div className="mod-opp-name">{o.name}</div>
                      <div className="mod-opp-meta faint">
                        <span className="tabular">{o.value ? formatMoney(o.value, o.currency) : "No value"}</span>
                        {who && <span className="truncate">· {who.name}</span>}
                      </div>
                      {o.expectedClose && <div className="faint mod-opp-meta tabular">Close {formatDueDate(o.expectedClose)}</div>}
                      {o.projectId && <div className="chip" data-tone="accent">Project</div>}
                    </article>
                  </ContextMenu>
                );
              })}
            </section>
          );
        })}
      </div>
      <p className="faint mod-hint">Drag cards between stages. Right-click a deal to turn it into a project. Stage names: {STAGES.map((s) => stageLabel(s.id)).join(" → ")}.</p>
    </div>
  );
}

export function NewOpportunity({ onClose, personId }: { onClose: () => void; personId?: Id }) {
  const [name, setName] = useState("");
  return (
    <div className="composer">
      <Handshake size={15} strokeWidth={1.75} className="faint" />
      <input
        autoFocus
        className="composer-input"
        placeholder="Opportunity, e.g. Website redesign for Acme"
        aria-label="New opportunity name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            const p = personId ? useData.getState().tables.people.get(personId) : undefined;
            createOpportunity({ name, personId: p?.kind === "person" ? p.id : null, orgId: p?.kind === "organisation" ? p.id : (p?.orgId ?? null) });
            setName("");
            onClose();
          }
          if (e.key === "Escape") onClose();
        }}
        onBlur={() => !name.trim() && onClose()}
      />
      <span className="composer-hint"><Kbd keys="enter" /> add</span>
    </div>
  );
}
