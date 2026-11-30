import { useMemo, useRef, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { AlertTriangle, Check, FileText, Paperclip, Plus, Star, Upload, X } from "lucide-react";
import {
  attachmentUrl, createPerson, createRecord, getRecord, recordsOf, saveAttachment, setPropertyOptions, setRecordValue, useData,
} from "@/data/store";
import {
  BUILTIN_LABEL, formatValue, isBuiltin, liveRelationIds, optionById, OPTION_COLORS, parseInput, PROPERTY_TYPES, recordTitle, relationTitle,
  titleProp, type DateRange, type Resolver,
} from "@/domain/database";
import { today } from "@/domain/dates";
import { newId } from "@/domain/ids";
import type { Collection, DbRecord, Id, PropertyDef, SelectOption } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { ProgressBar } from "../projects/projectUi";

export interface StoredFile {
  id: string;
  name: string;
  type: string;
  size: number;
}

// ---- Display ---------------------------------------------------------------------

export function OptionChip({ option, onRemove }: { option: SelectOption; onRemove?: () => void }) {
  return (
    <span className="db-chip" style={{ "--chip": option.color } as React.CSSProperties}>
      {option.group && <span className="db-status-dot" data-group={option.group} />}
      <span className="truncate">{option.name}</span>
      {onRemove && (
        <button className="db-chip-x" aria-label={`Remove ${option.name}`} onClick={(e) => (e.stopPropagation(), onRemove())}>
          <X size={10} strokeWidth={2.5} />
        </button>
      )}
    </span>
  );
}

const safeHref = (url: string) => {
  const u = url.trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (/^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(u)) return `https://${u}`;
  return null;
};

function openFile(f: StoredFile) {
  void attachmentUrl(f.id).then((url) => {
    if (url) window.open(url, "_blank", "noopener");
    else toast({ title: "File not found", description: "It may have been removed from this device.", tone: "danger" });
  });
}

export function Stars({ value, max = 5, onChange, label }: { value: number; max?: number; onChange?: (v: number | null) => void; label: string }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <span className="db-stars" role={onChange ? "radiogroup" : "img"} aria-label={onChange ? label : `${label}: ${value} of ${max}`} onMouseLeave={() => setHover(0)}>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) =>
        onChange ? (
          <button
            key={n}
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} of ${max}`}
            data-on={shown >= n || undefined}
            onMouseEnter={() => setHover(n)}
            onClick={(e) => (e.stopPropagation(), onChange(value === n ? null : n))}
          >
            <Star size={13} strokeWidth={1.75} />
          </button>
        ) : (
          <Star key={n} size={13} strokeWidth={1.75} data-on={shown >= n || undefined} />
        ),
      )}
    </span>
  );
}

/** Read-only rendering of one value, used by every view. */
export function CellValue({ p, r, res, wrap }: { p: PropertyDef; r: DbRecord; res: Resolver; wrap?: boolean }) {
  const v = res.value(r, p);
  const err = res.error(r, p);
  if (err) {
    return (
      <span className="db-cell-error" title={err}>
        <AlertTriangle size={12} strokeWidth={2} /> Error
      </span>
    );
  }
  switch (p.type) {
    case "title":
      return <span className={wrap ? "db-title" : "db-title truncate"}>{(v as string) || <span className="faint">Untitled</span>}</span>;
    case "checkbox":
      return <span className="db-check" data-on={v === true || undefined} aria-label={v === true ? "Checked" : "Unchecked"}>{v === true && <Check size={11} strokeWidth={3} />}</span>;
    case "select": case "status": {
      const o = optionById(p, v);
      return o ? <OptionChip option={o} /> : null;
    }
    case "multiSelect":
      return (
        <span className="db-chips">
          {(Array.isArray(v) ? (v as Id[]) : []).map((id) => optionById(p, id)).filter((o): o is SelectOption => !!o).map((o) => <OptionChip key={o.id} option={o} />)}
        </span>
      );
    case "person":
      return (
        <span className="db-chips">
          {(Array.isArray(v) ? (v as string[]) : []).map((n) => {
            const contact = personByName(n);
            return contact ? (
              <button key={n} className="db-person db-person-link" title={`Open ${n}`} onClick={(e) => (e.stopPropagation(), navigate({ kind: "person", id: contact.id }))}>
                <span className="db-avatar" aria-hidden>{n.slice(0, 1).toUpperCase()}</span>{n}
              </button>
            ) : (
              <span key={n} className="db-person"><span className="db-avatar" aria-hidden>{n.slice(0, 1).toUpperCase()}</span>{n}</span>
            );
          })}
        </span>
      );
    case "relation": {
      const ids = liveRelationIds(res.ctx, p, v);
      return (
        <span className="db-chips">
          {ids.map((id) => (
            <button
              key={id}
              className="db-rel"
              onClick={(e) => {
                e.stopPropagation();
                const t = p.relation!.target;
                if (t === "pages") navigate({ kind: "page", id });
                else if (t === "projects") navigate({ kind: "project", id });
                else if (t === "tasks") navigate({ kind: "tasks", view: "anytime" });
                else navigate({ kind: "record", id });
              }}
            >
              <FileText size={11} strokeWidth={2} />
              <span className="truncate">{relationTitle(res.ctx, p.relation!.target, id) || "Untitled"}</span>
            </button>
          ))}
        </span>
      );
    }
    case "file":
      return (
        <span className="db-chips">
          {(Array.isArray(v) ? (v as StoredFile[]) : []).map((f) => (
            <button key={f.id + f.name} className="db-rel" onClick={(e) => (e.stopPropagation(), openFile(f))}>
              <Paperclip size={11} strokeWidth={2} /> <span className="truncate">{f.name}</span>
            </button>
          ))}
        </span>
      );
    case "url": {
      const href = typeof v === "string" ? safeHref(v) : null;
      if (!v) return null;
      return href ? (
        <a className="db-link truncate" href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{String(v)}</a>
      ) : <span className="truncate">{String(v)}</span>;
    }
    case "email":
      return v ? <a className="db-link truncate" href={`mailto:${encodeURIComponent(String(v)).replace(/%40/g, "@")}`} onClick={(e) => e.stopPropagation()}>{String(v)}</a> : null;
    case "rating":
      return typeof v === "number" && v > 0 ? <Stars value={v} max={p.max ?? 5} label={p.name} /> : null;
    case "progress": {
      if (typeof v !== "number") return null;
      const ratio = Math.max(0, Math.min(1, v / (p.max || 100)));
      return (
        <span className="db-progress">
          <ProgressBar ratio={ratio} />
          <span className="tabular faint">{Math.round(ratio * 100)}%</span>
        </span>
      );
    }
    case "number": case "currency":
      return <span className="tabular db-num">{formatValue(p, v, res.ctx)}</span>;
    case "rollup": case "formula": {
      if (typeof v === "boolean") return <span className="db-check" data-on={v || undefined}>{v && <Check size={11} strokeWidth={3} />}</span>;
      const t = formatValue(p, v, res.ctx);
      return <span className={typeof v === "number" ? "tabular db-num" : wrap ? "" : "truncate"}>{t}</span>;
    }
    default: {
      const t = formatValue(p, v, res.ctx);
      return t ? <span className={wrap ? "db-wrap" : "truncate"}>{t}</span> : null;
    }
  }
}

// ---- Editors -------------------------------------------------------------------

/** Types edited in place with a text input; the rest open a popover. */
export const INLINE_TYPES = new Set(["title", "text", "url", "email", "number", "currency", "progress"]);

function valueToInput(p: PropertyDef, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (p.type === "currency" && typeof v === "number") return (v / 10 ** (p.decimals ?? 2)).toFixed(p.decimals ?? 2);
  if (p.type === "number" && p.numberFormat === "percent" && typeof v === "number") return `${Math.round(v * 10000) / 100}%`;
  return String(v);
}

export function InlineInput({ p, r, onDone, initial }: { p: PropertyDef; r: DbRecord; onDone: (move?: "down" | "right" | "left") => void; initial?: string }) {
  const [text, setText] = useState(initial ?? valueToInput(p, r.values[p.id]));
  const done = useRef(false);
  const save = (move?: "down" | "right" | "left") => {
    if (done.current) return;
    done.current = true;
    const parsed = parseInput(p, text);
    const cur = r.values[p.id] ?? null;
    if (parsed && parsed.value !== cur && !(parsed.value === null && cur === null) && !(parsed.value === "" && cur === null)) {
      if (PROPERTY_TYPES[p.type].numeric && text.trim() && parsed.value === null) toast({ title: `“${text}” isn't a number`, tone: "danger" });
      else setRecordValue(r.id, p.id, parsed.value, `Edit ${p.name}`);
    }
    onDone(move);
  };
  const multiline = p.type === "text";
  const common = {
    autoFocus: true,
    className: "db-input",
    value: text,
    "aria-label": p.name,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value),
    onBlur: () => save(),
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (initial !== undefined) e.target.setSelectionRange(e.target.value.length, e.target.value.length);
      else e.target.select();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Enter" && !(multiline && e.shiftKey)) {
        e.preventDefault();
        save("down");
      } else if (e.key === "Tab") {
        e.preventDefault();
        save(e.shiftKey ? "left" : "right");
      } else if (e.key === "Escape") {
        e.preventDefault();
        done.current = true;
        onDone();
      }
    },
  };
  return multiline ? <textarea rows={1} {...common} /> : <input inputMode={PROPERTY_TYPES[p.type].numeric ? "decimal" : undefined} type={p.type === "email" ? "email" : "text"} {...common} />;
}

export function OptionPicker({ c, p, value, onChange }: { c: Collection; p: PropertyDef; value: unknown; onChange: (v: unknown) => void }) {
  const multi = p.type === "multiSelect";
  const selected = multi ? (Array.isArray(value) ? (value as Id[]) : []) : value ? [value as Id] : [];
  const [q, setQ] = useState("");
  const options = p.options ?? [];
  const shown = options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = options.some((o) => o.name.toLowerCase() === q.trim().toLowerCase());
  const [active, setActive] = useState(0);
  const toggle = (id: Id) => {
    if (multi) onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
    else onChange(selected[0] === id ? null : id);
  };
  const create = () => {
    const name = q.trim();
    if (!name) return;
    const o: SelectOption = { id: newId(), name, color: OPTION_COLORS[(options.length + 1) % OPTION_COLORS.length]!, ...(p.type === "status" ? { group: "todo" as const } : {}) };
    setPropertyOptions(c.id, p.id, [...options, o]);
    toggle(o.id);
    setQ("");
  };
  const groups = p.type === "status" ? (["todo", "doing", "done"] as const) : [null];
  return (
    <div className="db-picker">
      <div className="db-picker-selected">
        {selected.map((id) => optionById(p, id)).filter((o): o is SelectOption => !!o).map((o) => <OptionChip key={o.id} option={o} onRemove={() => toggle(o.id)} />)}
        <input
          autoFocus
          className="db-picker-input"
          placeholder={options.length ? "Search or create…" : "Type to create an option…"}
          value={q}
          aria-label={`${p.name} options`}
          onChange={(e) => (setQ(e.target.value), setActive(0))}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, shown.length - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
            else if (e.key === "Enter") {
              e.preventDefault();
              if (q.trim() && !exact && !shown[active]) create();
              else if (shown[active]) (toggle(shown[active]!.id), setQ(""));
              else create();
            } else if (e.key === "Backspace" && !q && selected.length && multi) toggle(selected[selected.length - 1]!);
          }}
        />
      </div>
      <div className="db-picker-list" role="listbox" aria-label={p.name} aria-multiselectable={multi}>
        {groups.map((g) => {
          const list = shown.filter((o) => (g ? (o.group ?? "todo") === g : true));
          if (!list.length) return null;
          return (
            <div key={g ?? "all"}>
              {g && <div className="menu-label">{g === "todo" ? "To-do" : g === "doing" ? "In progress" : "Complete"}</div>}
              {list.map((o) => {
                const i = shown.indexOf(o);
                return (
                  <button
                    key={o.id}
                    role="option"
                    aria-selected={selected.includes(o.id)}
                    className="menu-item"
                    data-highlighted={i === active || undefined}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => toggle(o.id)}
                  >
                    <OptionChip option={o} />
                    {selected.includes(o.id) && <Check className="menu-check" size={14} />}
                  </button>
                );
              })}
            </div>
          );
        })}
        {q.trim() && !exact && (
          <button className="menu-item" onClick={create}>
            <Plus size={14} /> Create <OptionChip option={{ id: "new", name: q.trim(), color: OPTION_COLORS[(options.length + 1) % OPTION_COLORS.length]! }} />
          </button>
        )}
      </div>
    </div>
  );
}

function DateEditor({ p, value, onChange }: { p: PropertyDef; value: unknown; onChange: (v: unknown) => void }) {
  const range = p.type === "dateRange";
  const r = (range ? (value as DateRange | null) : { start: (value as string) ?? null, end: null }) ?? { start: null, end: null };
  const type = p.includeTime ? "datetime-local" : "date";
  const norm = (s: string) => (s ? (p.includeTime ? s.slice(0, 16) : s.slice(0, 10)) : null);
  const set = (patch: Partial<DateRange>) => {
    const next = { ...r, ...patch };
    if (range) {
      if (!next.start && !next.end) return onChange(null);
      if (next.start && next.end && next.end < next.start) next.end = next.start;
      onChange({ start: next.start ?? next.end, end: next.end ?? next.start });
    } else onChange(next.start);
  };
  return (
    <div className="db-date-editor">
      <span className="db-date-row">
        <span className="faint">{range ? "Start" : "Date"}</span>
        <input autoFocus className="input" type={type} value={(r.start && (p.includeTime ? r.start : r.start.slice(0, 10))) ?? ""} aria-label={range ? `${p.name} start` : p.name} onChange={(e) => set({ start: norm(e.target.value) })} />
      </span>
      {range && (
        <span className="db-date-row">
          <span className="faint">End</span>
          <input className="input" type={type} value={(r.end && (p.includeTime ? r.end : r.end.slice(0, 10))) ?? ""} aria-label={`${p.name} end`} onChange={(e) => set({ end: norm(e.target.value) })} />
        </span>
      )}
      <span className="db-date-actions">
        <button className="btn btn-ghost btn-sm" onClick={() => set(range ? { start: today(), end: r.end && r.end > today() ? r.end : today() } : { start: today() })}>Today</button>
        <button className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>Clear</button>
      </span>
    </div>
  );
}

function PersonEditor({ c, p, value, onChange }: { c: Collection; p: PropertyDef; value: unknown; onChange: (v: unknown) => void }) {
  const people = Array.isArray(value) ? (value as string[]) : [];
  const [q, setQ] = useState("");
  const known = useMemo(() => {
    // Contacts from People first, then names already used in this property.
    const s = new Set<string>();
    for (const x of useData.getState().tables.people.values()) if (!x.deletedAt && !x.archivedAt && x.kind === "person") s.add(x.name);
    for (const r of recordsOf(c.id)) for (const n of (Array.isArray(r.values[p.id]) ? (r.values[p.id] as string[]) : [])) s.add(n);
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [c.id, p.id]);
  const suggestions = known.filter((n) => !people.includes(n) && n.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  const add = (n: string) => {
    const name = n.trim();
    if (name && !people.includes(name)) onChange([...people, name]);
    setQ("");
  };
  return (
    <div className="db-picker">
      <div className="db-picker-selected">
        {people.map((n) => (
          <span key={n} className="db-person">
            <span className="db-avatar" aria-hidden>{n.slice(0, 1).toUpperCase()}</span>{n}
            <button className="db-chip-x" aria-label={`Remove ${n}`} onClick={() => onChange(people.filter((x) => x !== n))}><X size={10} strokeWidth={2.5} /></button>
          </span>
        ))}
        <input
          autoFocus className="db-picker-input" placeholder="Add a name…" value={q} aria-label={`${p.name} name`}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") (e.preventDefault(), add(q || suggestions[0] || ""));
            else if (e.key === "Backspace" && !q && people.length) onChange(people.slice(0, -1));
          }}
        />
      </div>
      {suggestions.length > 0 && (
        <div className="db-picker-list">
          {suggestions.map((n) => <button key={n} className="menu-item" onClick={() => add(n)}><span className="db-avatar" aria-hidden>{n.slice(0, 1).toUpperCase()}</span>{n}</button>)}
        </div>
      )}
      <p className="db-picker-note faint">Names that match someone in People link to their contact page.{q.trim() && !personByName(q.trim()) && <> <button className="home-more" onClick={() => (createPerson({ name: q.trim() }), add(q))}>Add “{q.trim()}” to People</button></>}</p>
    </div>
  );
}

function RelationPicker({ p, value, onChange, res }: { p: PropertyDef; value: unknown; onChange: (v: unknown) => void; res: Resolver }) {
  const target = p.relation!.target;
  const ids = liveRelationIds(res.ctx, p, value);
  const [q, setQ] = useState("");
  const tables = useData((s) => s.tables);
  const single = p.relation?.limit === 1;
  const tc = !isBuiltin(target) ? res.ctx.collections.get(target) : undefined;
  const candidates = useMemo(() => {
    const query = q.trim().toLowerCase();
    const out: Array<{ id: Id; title: string }> = [];
    const push = (id: Id, title: string) => {
      if (!query || title.toLowerCase().includes(query)) out.push({ id, title });
    };
    if (target === "tasks") for (const t of tables.tasks.values()) !t.deletedAt && push(t.id, t.title);
    else if (target === "pages") for (const pg of tables.pages.values()) !pg.deletedAt && !pg.private && !pg.recordId && push(pg.id, pg.title || "Untitled");
    else if (target === "projects") for (const pr of tables.projects.values()) !pr.deletedAt && push(pr.id, pr.name);
    else if (tc) for (const r of recordsOf(tc.id)) push(r.id, recordTitle(tc, r) || "Untitled");
    return out.slice(0, 60);
  }, [q, target, tables, tc]);
  const toggle = (id: Id) => {
    if (single) onChange(ids[0] === id ? [] : [id]);
    else onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  };
  const create = () => {
    if (!tc || !q.trim()) return;
    const r = createRecord(tc.id, { [titleProp(tc).id]: q.trim() });
    toggle(r.id);
    setQ("");
  };
  const label = tc?.name ?? (isBuiltin(target) ? BUILTIN_LABEL[target] : "records");
  return (
    <div className="db-picker">
      <div className="db-picker-selected">
        {ids.map((id) => (
          <span key={id} className="db-rel">
            <span className="truncate">{relationTitle(res.ctx, target, id) || "Untitled"}</span>
            <button className="db-chip-x" aria-label="Remove link" onClick={() => toggle(id)}><X size={10} strokeWidth={2.5} /></button>
          </span>
        ))}
        <input
          autoFocus className="db-picker-input" placeholder={`Search ${label.toLowerCase()}…`} value={q} aria-label={`Link ${label}`}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (candidates[0]) (toggle(candidates[0].id), setQ(""));
              else create();
            }
          }}
        />
      </div>
      <div className="db-picker-list" role="listbox" aria-label={label}>
        {candidates.map((x) => (
          <button key={x.id} role="option" aria-selected={ids.includes(x.id)} className="menu-item" onClick={() => toggle(x.id)}>
            <FileText size={14} strokeWidth={1.75} /> <span className="truncate grow">{x.title}</span>
            {ids.includes(x.id) && <Check className="menu-check" size={14} />}
          </button>
        ))}
        {!candidates.length && !q.trim() && <div className="menu-label">No {label.toLowerCase()} yet</div>}
        {tc && q.trim() && !candidates.some((x) => x.title.toLowerCase() === q.trim().toLowerCase()) && (
          <button className="menu-item" onClick={create}><Plus size={14} /> New record “{q.trim()}” in {tc.name}</button>
        )}
      </div>
    </div>
  );
}

function FileEditor({ p, value, onChange }: { p: PropertyDef; value: unknown; onChange: (v: unknown) => void }) {
  const files = Array.isArray(value) ? (value as StoredFile[]) : [];
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const added: StoredFile[] = [];
      for (const f of list) added.push({ id: await saveAttachment(f), name: f.name, type: f.type, size: f.size });
      onChange([...files, ...added]);
    } catch (e) {
      toast({ title: "Couldn't add the file", description: String((e as Error).message ?? e), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="db-picker">
      <div className="db-picker-list">
        {files.map((f, i) => (
          <div key={f.id + i} className="menu-item">
            <Paperclip size={14} strokeWidth={1.75} />
            <button className="grow truncate db-file-name" onClick={() => openFile(f)}>{f.name}</button>
            <span className="faint tabular">{f.size < 1024 * 1024 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1024 / 1024).toFixed(1)} MB`}</span>
            <button className="db-chip-x" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><X size={12} strokeWidth={2.25} /></button>
          </div>
        ))}
      </div>
      <button autoFocus className="btn btn-secondary btn-sm" disabled={busy} onClick={() => input.current?.click()}>
        <Upload strokeWidth={1.75} /> {busy ? "Adding…" : "Add files"}
      </button>
      <input ref={input} type="file" multiple hidden aria-label={`${p.name} files`} onChange={(e) => void upload(e.target.files)} />
      <p className="db-picker-note faint">Files are stored on this device with your workspace.</p>
    </div>
  );
}

/** Popover editor for non-inline types. */
export function PopoverEditor({ c, p, r, res }: { c: Collection; p: PropertyDef; r: DbRecord; res: Resolver }) {
  const live = useData((s) => s.tables.dbRecords.get(r.id)) ?? r;
  const liveCollection = useData((s) => s.tables.collections.get(c.id)) ?? c;
  const lp = liveCollection.properties.find((x) => x.id === p.id) ?? p;
  const set = (v: unknown) => setRecordValue(r.id, p.id, v, `Edit ${p.name}`);
  const v = live.values[p.id];
  switch (p.type) {
    case "select": case "status": case "multiSelect": return <OptionPicker c={liveCollection} p={lp} value={v} onChange={set} />;
    case "date": case "dateRange": return <DateEditor p={lp} value={v} onChange={set} />;
    case "person": return <PersonEditor c={liveCollection} p={lp} value={v} onChange={set} />;
    case "relation": return <RelationPicker p={lp} value={v} onChange={set} res={res} />;
    case "file": return <FileEditor p={lp} value={v} onChange={set} />;
    default: return null;
  }
}

/**
 * A value that edits in place. Checkbox and rating toggle directly; text-like
 * types become an input; the rest open a popover anchored to the cell.
 */
export function EditableCell({
  c, p, r, res, editing: editingProp, onEditingChange, onDone, initial, className, placeholder, wrap,
}: {
  c: Collection;
  p: PropertyDef;
  r: DbRecord;
  res: Resolver;
  editing?: boolean;
  onEditingChange?: (e: boolean) => void;
  onDone?: (move?: "down" | "right" | "left") => void;
  initial?: string;
  className?: string;
  placeholder?: ReactNode;
  wrap?: boolean;
}) {
  const [own, setOwn] = useState(false);
  const editing = editingProp ?? own;
  const setEditing = (e: boolean) => (onEditingChange ? onEditingChange(e) : setOwn(e));
  const computed = PROPERTY_TYPES[p.type].computed;
  const cls = `db-cell ${className ?? ""}`;

  if (p.type === "checkbox") {
    const on = r.values[p.id] === true;
    return (
      <span className={cls}>
        <button
          className="db-check db-check-btn"
          role="checkbox"
          aria-checked={on}
          aria-label={`${p.name}: ${recordTitle(c, r) || "Untitled"}`}
          data-on={on || undefined}
          onClick={(e) => (e.stopPropagation(), setRecordValue(r.id, p.id, !on, on ? `Uncheck ${p.name}` : `Check ${p.name}`))}
        >
          {on && <Check size={11} strokeWidth={3} />}
        </button>
      </span>
    );
  }
  if (p.type === "rating") {
    return (
      <span className={cls}>
        <Stars value={(r.values[p.id] as number) ?? 0} max={p.max ?? 5} label={p.name} onChange={(v) => setRecordValue(r.id, p.id, v, `Rate ${p.name}`)} />
      </span>
    );
  }
  if (computed) return <span className={cls} data-readonly><CellValue p={p} r={r} res={res} wrap={wrap} /></span>;
  if (INLINE_TYPES.has(p.type)) {
    if (editing) return <span className={`${cls} db-cell-editing`}><InlineInput p={p} r={r} initial={initial} onDone={(m) => (setEditing(false), onDone?.(m))} /></span>;
    const empty = r.values[p.id] === undefined || r.values[p.id] === "" || r.values[p.id] === null;
    return (
      <button className={cls} onClick={() => setEditing(true)} aria-label={`Edit ${p.name}`}>
        {empty ? placeholder ?? null : <CellValue p={p} r={r} res={res} wrap={wrap} />}
      </button>
    );
  }
  const empty = res.text(r, p) === "";
  return (
    <Popover.Root open={editing} onOpenChange={(o) => (setEditing(o), !o && onDone?.())}>
      <Popover.Trigger asChild>
        <button className={cls} aria-label={`Edit ${p.name}`}>
          {empty ? placeholder ?? null : <CellValue p={p} r={r} res={res} wrap={wrap} />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu db-popover" align="start" sideOffset={4} collisionPadding={8} onKeyDown={(e) => e.stopPropagation()}>
          <PopoverEditor c={c} p={p} r={r} res={res} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Opens a record. Relations to built-ins open their own views. */
export function openRecord(id: Id, opts: { newTab?: boolean } = {}) {
  if (!getRecord("dbRecords", id)) return;
  navigate({ kind: "record", id }, opts);
}


/** The live contact with exactly this name (people, not organisations). */
function personByName(name: string) {
  const n = name.trim().toLowerCase();
  for (const x of useData.getState().tables.people.values()) if (!x.deletedAt && x.kind === "person" && x.name.trim().toLowerCase() === n) return x;
  return undefined;
}
