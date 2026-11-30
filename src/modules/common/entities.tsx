import type { LucideIcon } from "lucide-react";
import {
  Building2, CircleCheck, Database, FileText, FolderKanban, GraduationCap, Library, Link2, Plus, Rows3, Target, User, Wallet, X,
} from "lucide-react";
import { useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { linkEntities, refsOf, unlinkEntities, useData, type Ref } from "@/data/store";
import type { EntityType, Id } from "@/domain/types";
import type { Route } from "@/app/routes";
import { navigate } from "@/state/ui";
import { fuzzyFilter } from "@/domain/fuzzy";

export interface EntityInfo {
  title: string;
  icon: LucideIcon;
  route: Route | null;
  kindLabel: string;
  gone: boolean;
}

/** Title, icon and route for any linked entity. */
export function entityInfo(ref: Ref): EntityInfo {
  const { tables } = useData.getState();
  const mk = (title: string | undefined, icon: LucideIcon, route: Route | null, kindLabel: string, deletedAt?: number | null): EntityInfo =>
    ({ title: title?.trim() || "Untitled", icon, route, kindLabel, gone: title === undefined || !!deletedAt });
  switch (ref.type) {
    case "page": {
      const p = tables.pages.get(ref.id);
      return mk(p?.title, FileText, { kind: "page", id: ref.id }, "Page", p?.deletedAt);
    }
    case "task": {
      const t = tables.tasks.get(ref.id);
      return mk(t?.title, CircleCheck, null, "Task", t?.deletedAt);
    }
    case "project": {
      const p = tables.projects.get(ref.id);
      return mk(p?.name, FolderKanban, { kind: "project", id: ref.id }, "Project", p?.deletedAt);
    }
    case "goal": {
      const g = tables.goals.get(ref.id);
      return mk(g?.name, Target, { kind: "goal", id: ref.id }, "Goal", g?.deletedAt);
    }
    case "person": {
      const p = tables.people.get(ref.id);
      return mk(p?.name, p?.kind === "organisation" ? Building2 : User, { kind: "person", id: ref.id }, p?.kind === "organisation" ? "Organisation" : "Person", p?.deletedAt);
    }
    case "skill": {
      const s = tables.skills.get(ref.id);
      return mk(s?.name, GraduationCap, { kind: "skill", id: ref.id }, "Skill", s?.deletedAt);
    }
    case "learning": {
      const l = tables.learningItems.get(ref.id);
      return mk(l?.title, GraduationCap, { kind: "learning", view: "library" }, "Library item", l?.deletedAt);
    }
    case "resource": {
      const r = tables.resources.get(ref.id);
      return mk(r?.title, Library, { kind: "resource", id: ref.id }, "Resource", r?.deletedAt);
    }
    case "account": {
      const a = tables.accounts.get(ref.id);
      return mk(a?.name, Wallet, { kind: "finance", view: "transactions", accountId: ref.id }, "Account", a?.deletedAt);
    }
    case "collection": {
      const c = tables.collections.get(ref.id);
      return mk(c?.name, Database, { kind: "database", id: ref.id }, "Database", c?.deletedAt);
    }
    case "record":
      return mk(tables.dbRecords.has(ref.id) ? "Record" : undefined, Rows3, { kind: "record", id: ref.id }, "Record");
    default:
      return mk(undefined, Link2, null, ref.type);
  }
}

/** Candidates for the link picker. */
function linkCandidates(exclude: Set<Id>): Array<Ref & { title: string; kind: string; icon: LucideIcon }> {
  const { tables } = useData.getState();
  const out: Array<Ref & { title: string; kind: string; icon: LucideIcon }> = [];
  const add = (type: EntityType, id: Id, title: string, kind: string, icon: LucideIcon) => !exclude.has(id) && out.push({ type, id, title: title || "Untitled", kind, icon });
  for (const p of tables.projects.values()) if (!p.deletedAt) add("project", p.id, p.name, "Project", FolderKanban);
  for (const p of tables.people.values()) if (!p.deletedAt) add("person", p.id, p.name, p.kind === "organisation" ? "Organisation" : "Person", p.kind === "organisation" ? Building2 : User);
  for (const s of tables.skills.values()) if (!s.deletedAt) add("skill", s.id, s.name, "Skill", GraduationCap);
  for (const g of tables.goals.values()) if (!g.deletedAt) add("goal", g.id, g.name, "Goal", Target);
  for (const r of tables.resources.values()) if (!r.deletedAt) add("resource", r.id, r.title, "Resource", Library);
  for (const p of tables.pages.values()) if (!p.deletedAt && !p.private && !p.recordId) add("page", p.id, p.title, "Page", FileText);
  return out;
}

/** "Linked" panel: shows every ref to this entity and lets you add more. */
export function LinksPanel({ self, label = "Linked", hint }: { self: Ref; label?: string; hint?: string }) {
  useData((s) => s.versions.relations);
  const refs = refsOf(self.id);
  return (
    <section className="mod-links" aria-label={label}>
      <div className="inspector-label mod-links-head">
        <span>{label}</span>
        <LinkPicker self={self} />
      </div>
      {!refs.length && <div className="faint mod-links-empty">{hint ?? "Link projects, people, pages, skills or resources."}</div>}
      <ul>
        {refs.map((r) => {
          const info = entityInfo(r);
          const Icon = info.icon;
          return (
            <li key={r.id} className="mod-link" data-gone={info.gone || undefined}>
              <button className="mod-link-open" disabled={!info.route || info.gone} onClick={(e) => info.route && navigate(info.route, { newTab: e.metaKey || e.ctrlKey })}>
                <Icon size={14} strokeWidth={1.75} />
                <span className="truncate">{info.title}</span>
                <span className="faint mod-link-kind">{info.gone ? "Deleted" : info.kindLabel}</span>
              </button>
              <button className="mod-link-x" aria-label={`Unlink ${info.title}`} onClick={() => unlinkEntities(self.id, r.id)}><X size={12} /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function LinkPicker({ self }: { self: Ref }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const items = useMemo(() => {
    if (!open) return [];
    const ex = new Set([self.id, ...refsOf(self.id).map((r) => r.id)]);
    const all = linkCandidates(ex);
    if (!q.trim()) return all.slice(0, 40);
    return fuzzyFilter(all, q, (c) => c.title, 40).map((x) => x.item);
  }, [open, q, self.id]);
  return (
    <Popover.Root open={open} onOpenChange={(o) => (setOpen(o), setQ(""))}>
      <Popover.Trigger asChild>
        <button className="mod-links-add" aria-label="Add link"><Plus size={13} strokeWidth={2} /> Link</button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu mod-picker" align="end" sideOffset={4}>
          <input autoFocus className="input mod-picker-input" placeholder="Search projects, people, pages…" aria-label="Search items to link" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && items[0]) {
                linkEntities(self, items[0]);
                setOpen(false);
              }
            }} />
          <div className="mod-picker-list" role="listbox" aria-label="Items">
            {items.map((c) => {
              const Icon = c.icon;
              return (
                <button key={c.id} role="option" aria-selected={false} className="menu-item" onClick={() => (linkEntities(self, c), setOpen(false))}>
                  <Icon size={14} strokeWidth={1.75} /> <span className="truncate">{c.title}</span> <span className="faint mod-link-kind">{c.kind}</span>
                </button>
              );
            })}
            {!items.length && <div className="faint mod-picker-empty">Nothing to link</div>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
