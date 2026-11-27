import { useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDown, ArrowUp, Calendar, CalendarRange, CheckSquare, ChevronLeft, CircleDot, Clock, DollarSign, EyeOff, FileText, Filter,
  FunctionSquare, GitMerge, GripVertical, Hash, Link2, ListChecks, Mail, Paperclip, Plus, Sigma, Star, Tags, Trash2, Type, User, X, Gauge, History,
} from "lucide-react";
import { Button, Dialog, Switch } from "@/design/ui";
import { addProperty, deleteProperty, recordsOf, updateProperty, useData } from "@/data/store";
import {
  ADDABLE_TYPES, BUILTIN_FIELDS, BUILTIN_LABEL, createResolver as createPreviewResolver, formatValue, isBuiltin, newProperty, OPTION_COLORS, PROPERTY_TYPES, ROLLUP_FNS, type Resolver,
} from "@/domain/database";
import { compile, FormulaError, FUNCTIONS } from "@/domain/formula";
import { newId } from "@/domain/ids";
import type { BuiltinTarget, Collection, PropertyDef, PropertyType, RollupFn, SelectOption } from "@/domain/types";

export const TYPE_ICON: Record<PropertyType, LucideIcon> = {
  title: Type, text: FileText, number: Hash, currency: DollarSign, date: Calendar, dateRange: CalendarRange, checkbox: CheckSquare,
  select: CircleDot, multiSelect: Tags, status: ListChecks, rating: Star, url: Link2, email: Mail, person: User, file: Paperclip,
  relation: GitMerge, rollup: Sigma, formula: FunctionSquare, progress: Gauge, createdTime: Clock, modifiedTime: History,
};

export function PropIcon({ type, size = 13 }: { type: PropertyType; size?: number }) {
  const I = TYPE_ICON[type];
  return <I size={size} strokeWidth={1.75} className="db-prop-icon" aria-hidden />;
}

// ---- Options editor -----------------------------------------------------------

function OptionsEditor({ p, onChange }: { p: PropertyDef; onChange: (o: SelectOption[]) => void }) {
  const options = p.options ?? [];
  const [draft, setDraft] = useState("");
  const dragFrom = useRef<number | null>(null);
  const set = (i: number, patch: Partial<SelectOption>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const add = () => {
    const name = draft.trim();
    if (!name || options.some((o) => o.name.toLowerCase() === name.toLowerCase())) return;
    onChange([...options, { id: newId(), name, color: OPTION_COLORS[(options.length + 1) % OPTION_COLORS.length]!, ...(p.type === "status" ? { group: "todo" as const } : {}) }]);
    setDraft("");
  };
  return (
    <div className="db-options">
      <div className="menu-label">Options</div>
      {options.map((o, i) => (
        <div
          key={o.id}
          className="db-option-row"
          draggable
          onDragStart={() => (dragFrom.current = i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            const from = dragFrom.current;
            if (from === null || from === i) return;
            const next = [...options];
            const [m] = next.splice(from, 1);
            next.splice(i, 0, m!);
            onChange(next);
          }}
        >
          <GripVertical size={12} className="faint db-grip" aria-hidden />
          <button
            className="db-color-dot"
            style={{ background: o.color }}
            aria-label={`Colour of ${o.name}`}
            title="Change colour"
            onClick={() => set(i, { color: OPTION_COLORS[(OPTION_COLORS.indexOf(o.color) + 1) % OPTION_COLORS.length]! })}
          />
          <input className="db-option-name" defaultValue={o.name} aria-label="Option name" onBlur={(e) => e.target.value.trim() && e.target.value !== o.name && set(i, { name: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          {p.type === "status" && (
            <select className="db-select" value={o.group ?? "todo"} aria-label={`Group of ${o.name}`} onChange={(e) => set(i, { group: e.target.value as SelectOption["group"] })}>
              <option value="todo">To-do</option>
              <option value="doing">In progress</option>
              <option value="done">Complete</option>
            </select>
          )}
          <button className="db-chip-x" aria-label={`Delete option ${o.name}`} onClick={() => onChange(options.filter((_, j) => j !== i))}><X size={12} strokeWidth={2.25} /></button>
        </div>
      ))}
      <input className="input db-option-add" placeholder="Add an option…" value={draft} aria-label="New option" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} onBlur={add} />
    </div>
  );
}

// ---- Formula editor ------------------------------------------------------------

export function FormulaEditor({ c, p, res, onSave }: { c: Collection; p: PropertyDef; res: Resolver; onSave: (src: string) => void }) {
  const [src, setSrc] = useState(p.formula ?? "");
  const ref = useRef<HTMLTextAreaElement>(null);
  const sample = recordsOf(c.id)[0];
  const preview = useMemo(() => {
    if (!src.trim()) return { text: "", err: null as string | null };
    const ast = compile(src);
    if (ast instanceof FormulaError) return { text: "", err: ast.message };
    if (!sample) return { text: "Add a record to preview the result", err: null };
    // Evaluate against a throwaway copy of the property so the preview doesn't touch the cache.
    const tmp: PropertyDef = { ...p, id: `preview-${src.length}-${p.id}`, formula: src };
    const tc: Collection = { ...c, properties: [...c.properties.filter((x) => x.id !== p.id), { ...p, formula: src }, tmp] };
    const ctx = { ...res.ctx, collections: new Map(res.ctx.collections).set(c.id, tc) };
    // A fresh resolver so the edited formula is used.
    const r2 = createPreviewResolver(ctx);
    const err = r2.error(sample, tmp);
    return { text: err ? "" : formatValue(tmp, r2.value(sample, tmp), ctx), err };
  }, [src, sample, c, p, res]);
  const insert = (text: string) => {
    const el = ref.current;
    if (!el) return setSrc((s) => s + text);
    const { selectionStart: a, selectionEnd: b } = el;
    const next = src.slice(0, a) + text + src.slice(b);
    setSrc(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = a + (text.endsWith("()") ? text.length - 1 : text.length);
      el.setSelectionRange(pos, pos);
    });
  };
  return (
    <div className="db-formula">
      <textarea
        ref={ref}
        autoFocus
        className="input db-formula-input mono"
        rows={3}
        spellCheck={false}
        value={src}
        aria-label="Formula"
        placeholder='e.g. prop("Price") * prop("Quantity")'
        onChange={(e) => setSrc(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), onSave(src));
        }}
      />
      <div className="db-formula-result" data-error={!!preview.err || undefined} role="status">
        {preview.err ? preview.err : preview.text ? <>= <span className="mono">{preview.text}</span>{sample && <span className="faint"> (first record)</span>}</> : <span className="faint">Result appears here</span>}
      </div>
      <div className="db-formula-ref">
        <div>
          <div className="menu-label">Properties</div>
          {c.properties.filter((x) => x.id !== p.id).map((x) => (
            <button key={x.id} className="menu-item" onClick={() => insert(`prop("${x.name}")`)}><PropIcon type={x.type} /> {x.name}</button>
          ))}
        </div>
        <div>
          <div className="menu-label">Functions</div>
          {Object.entries(FUNCTIONS).map(([name, f]) => (
            <button key={name} className="menu-item" title={f.doc} onClick={() => insert(`${name}()`)}><span className="mono">{name}</span><span className="menu-hint truncate">{f.doc.replace(/^\w+/, "")}</span></button>
          ))}
        </div>
      </div>
      <div className="db-formula-foot">
        <span className="faint">Operators: + − × ÷ % ^ == != &lt; &gt; &amp;&amp; || !</span>
        <Button size="sm" variant="primary" onClick={() => onSave(src)} disabled={!!preview.err}>Save formula</Button>
      </div>
    </div>
  );
}


// ---- Type-specific settings ---------------------------------------------------

function TypeSettings({ c, p, res }: { c: Collection; p: PropertyDef; res: Resolver }) {
  const collections = useData((s) => s.tables.collections);
  const save = (patch: Partial<PropertyDef>, label?: string) => updateProperty(c.id, p.id, patch, label);
  const [formulaOpen, setFormulaOpen] = useState(false);
  switch (p.type) {
    case "select": case "multiSelect": case "status":
      return <OptionsEditor p={p} onChange={(options) => save({ options }, "Edit options")} />;
    case "number":
      return (
        <div className="db-settings">
          <label className="db-setting">Format
            <select className="db-select" value={p.numberFormat ?? "plain"} onChange={(e) => save({ numberFormat: e.target.value as PropertyDef["numberFormat"] })}>
              <option value="plain">Number</option>
              <option value="percent">Percent</option>
            </select>
          </label>
          <label className="db-setting">Decimals
            <input className="input db-num-input" type="number" min={0} max={8} value={p.decimals ?? ""} placeholder="Auto" onChange={(e) => save({ decimals: e.target.value === "" ? undefined : Math.max(0, Math.min(8, Number(e.target.value))) })} />
          </label>
        </div>
      );
    case "currency":
      return (
        <div className="db-settings">
          <label className="db-setting">Currency
            <select className="db-select" value={p.currency ?? "USD"} onChange={(e) => save({ currency: e.target.value })}>
              {["USD", "EUR", "GBP", "AUD", "CAD", "NZD", "JPY", "CHF", "SEK", "INR", "CNY", "BRL", "ZAR"].map((cc) => <option key={cc} value={cc}>{cc}</option>)}
            </select>
          </label>
          <p className="db-picker-note faint">Amounts are stored as whole minor units (cents), so sums never drift.</p>
        </div>
      );
    case "rating": case "progress":
      return (
        <div className="db-settings">
          <label className="db-setting">{p.type === "rating" ? "Stars" : "Maximum"}
            <input className="input db-num-input" type="number" min={1} max={p.type === "rating" ? 10 : 1_000_000} value={p.max ?? (p.type === "rating" ? 5 : 100)} onChange={(e) => save({ max: Math.max(1, Number(e.target.value) || 1) })} />
          </label>
        </div>
      );
    case "date": case "dateRange":
      return (
        <div className="db-settings">
          <span className="db-setting">Include time <Switch checked={!!p.includeTime} onChange={(v) => save({ includeTime: v })} label="Include time" /></span>
        </div>
      );
    case "relation": {
      const t = p.relation!.target;
      return (
        <div className="db-settings">
          <span className="db-setting">Links to <strong>{isBuiltin(t) ? BUILTIN_LABEL[t] : collections.get(t)?.name ?? "a removed database"}</strong></span>
          <span className="db-setting">Limit to one <Switch checked={p.relation!.limit === 1} onChange={(v) => save({ relation: { ...p.relation!, limit: v ? 1 : null } })} label="Limit to one" /></span>
          <p className="db-picker-note faint">{p.relation!.reversePropId ? "Two-way: linked records show this one too." : "One-way: only this database shows the link."}</p>
        </div>
      );
    }
    case "rollup": {
      const cfg = p.rollup!;
      const relations = c.properties.filter((x) => x.type === "relation");
      const rel = relations.find((x) => x.id === cfg.relationPropId);
      const target = rel?.relation?.target;
      const fields: Array<{ id: string; name: string; type: PropertyType }> = !target ? [] : isBuiltin(target) ? BUILTIN_FIELDS[target]
        : (collections.get(target)?.properties ?? []).map((x) => ({ id: x.id, name: x.name, type: x.type }));
      const field = fields.find((f) => f.id === cfg.targetPropId) ?? fields[0];
      const fns = ROLLUP_FNS.filter((f) => (!f.numeric || (field && (PROPERTY_TYPES[field.type].numeric || field.type === "formula" || field.type === "rollup"))) && (!f.check || field?.type === "checkbox") && (!f.date || (field && PROPERTY_TYPES[field.type].dated)));
      return (
        <div className="db-settings">
          {!relations.length && <p className="db-picker-note">Add a relation property first; a rollup summarises the linked records.</p>}
          <label className="db-setting">Relation
            <select className="db-select" aria-label="Relation" value={cfg.relationPropId} onChange={(e) => save({ rollup: { ...cfg, relationPropId: e.target.value, targetPropId: null } })}>
              <option value="">Choose…</option>
              {relations.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          {rel && (
            <label className="db-setting">Property
              <select className="db-select" aria-label="Rollup property" value={field?.id ?? ""} onChange={(e) => save({ rollup: { ...cfg, targetPropId: e.target.value } })}>
                {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          )}
          {rel && (
            <label className="db-setting">Calculate
              <select className="db-select" aria-label="Calculate" value={cfg.fn} onChange={(e) => save({ rollup: { ...cfg, fn: e.target.value as RollupFn } })}>
                {fns.map((f) => <option key={f.fn} value={f.fn}>{f.label}</option>)}
              </select>
            </label>
          )}
        </div>
      );
    }
    case "formula":
      return (
        <div className="db-settings">
          <button className="db-formula-preview mono" onClick={() => setFormulaOpen(true)}>{p.formula?.trim() || <span className="faint">Write a formula…</span>}</button>
          <Dialog open={formulaOpen} onOpenChange={setFormulaOpen} title={`Formula: ${p.name}`} className="db-formula-dialog">
            <FormulaEditor c={c} p={p} res={res} onSave={(formula) => (save({ formula }, "Edit formula"), setFormulaOpen(false))} />
          </Dialog>
          <label className="db-setting">Show numbers as
            <select className="db-select" value={p.numberFormat ?? "plain"} onChange={(e) => save({ numberFormat: e.target.value as PropertyDef["numberFormat"] })}>
              <option value="plain">Number</option>
              <option value="percent">Percent</option>
            </select>
          </label>
        </div>
      );
    default:
      return null;
  }
}

// ---- Header menu ---------------------------------------------------------------------

export interface PropertyMenuActions {
  onSort?: (dir: "asc" | "desc") => void;
  onFilter?: () => void;
  onHide?: () => void;
}

/** Content of the popover opened from a column header or a record property label. */
export function PropertyPanel({ c, p, res, actions, onClose }: { c: Collection; p: PropertyDef; res: Resolver; actions?: PropertyMenuActions; onClose: () => void }) {
  const [typeOpen, setTypeOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const count = recordsOf(c.id).filter((r) => r.values[p.id] !== undefined).length;
  if (typeOpen) {
    return (
      <div className="db-prop-panel">
        <button className="menu-item" onClick={() => setTypeOpen(false)}><ChevronLeft size={14} /> Property type</button>
        <div className="menu-sep" />
        <div className="db-type-grid">
          {ADDABLE_TYPES.filter((t) => t !== "relation" && t !== "rollup").map((t) => (
            <button key={t} className="menu-item" aria-pressed={t === p.type} onClick={() => {
              updateProperty(c.id, p.id, { type: t }, `Change ${p.name} to ${PROPERTY_TYPES[t].label}`);
              setTypeOpen(false);
            }}>
              <PropIcon type={t} /> {PROPERTY_TYPES[t].label}
            </button>
          ))}
        </div>
        <p className="db-picker-note faint">Values convert where they can. Undo restores them exactly.</p>
      </div>
    );
  }
  return (
    <div className="db-prop-panel">
      <input
        autoFocus
        className="input"
        defaultValue={p.name}
        aria-label="Property name"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        onBlur={(e) => {
          const name = e.target.value.trim();
          if (name && name !== p.name) updateProperty(c.id, p.id, { name }, "Rename property");
        }}
      />
      {p.type !== "title" && p.type !== "relation" && p.type !== "rollup" && (
        <button className="menu-item" onClick={() => setTypeOpen(true)}>
          <PropIcon type={p.type} /> <span className="grow">Type</span> <span className="menu-hint">{PROPERTY_TYPES[p.type].label} ›</span>
        </button>
      )}
      <TypeSettings c={c} p={p} res={res} />
      {actions && (
        <>
          <div className="menu-sep" />
          {actions.onSort && <button className="menu-item" onClick={() => (actions.onSort!("asc"), onClose())}><ArrowUp size={14} /> Sort ascending</button>}
          {actions.onSort && <button className="menu-item" onClick={() => (actions.onSort!("desc"), onClose())}><ArrowDown size={14} /> Sort descending</button>}
          {actions.onFilter && <button className="menu-item" onClick={() => (actions.onFilter!(), onClose())}><Filter size={14} /> Filter by {p.name}</button>}
          {actions.onHide && p.type !== "title" && <button className="menu-item" onClick={() => (actions.onHide!(), onClose())}><EyeOff size={14} /> Hide in view</button>}
        </>
      )}
      {p.type !== "title" && (
        <>
          <div className="menu-sep" />
          <button className="menu-item" data-danger onClick={() => (count ? setConfirm(true) : (deleteProperty(c.id, p.id), onClose()))}><Trash2 size={14} /> Delete property</button>
        </>
      )}
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete “${p.name}”?`}
        footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" onClick={() => (deleteProperty(c.id, p.id), setConfirm(false), onClose())}>Delete property</Button></>}
      >
        <div className="dialog-body muted">{count.toLocaleString()} record{count === 1 ? " has" : "s have"} a value here. You can undo this right after.</div>
      </Dialog>
    </div>
  );
}

export function PropertyPopover({ c, p, res, actions, children, open, onOpenChange }: {
  c: Collection; p: PropertyDef; res: Resolver; actions?: PropertyMenuActions; children: React.ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const isOpen = open ?? own;
  const set = onOpenChange ?? setOwn;
  return (
    <Popover.Root open={isOpen} onOpenChange={set}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu db-popover db-prop-popover" align="start" sideOffset={4} collisionPadding={8} onKeyDown={(e) => e.stopPropagation()}>
          <PropertyPanel c={c} p={p} res={res} actions={actions} onClose={() => set(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ---- Add property ----------------------------------------------------------------------

export function AddPropertyPanel({ c, onAdded, viewId }: { c: Collection; onAdded: (p: PropertyDef) => void; viewId?: string }) {
  const [step, setStep] = useState<"type" | "relation">("type");
  const [name, setName] = useState("");
  const [twoWay, setTwoWay] = useState(true);
  const collections = useData((s) => s.tables.collections);
  const add = (type: PropertyType, extra: Partial<PropertyDef> = {}) => {
    const label = name.trim() || (type === "relation" ? "Related" : PROPERTY_TYPES[type].label);
    let n = label;
    for (let i = 2; c.properties.some((x) => x.name.toLowerCase() === n.toLowerCase()); i++) n = `${label} ${i}`;
    const p = addProperty(c.id, newProperty(type, n, extra), { twoWay, viewId });
    onAdded(p);
  };
  if (step === "relation") {
    const targets = [...collections.values()].filter((x) => !x.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
    return (
      <div className="db-prop-panel">
        <button className="menu-item" onClick={() => setStep("type")}><ChevronLeft size={14} /> Link to…</button>
        <div className="menu-sep" />
        <div className="menu-label">Databases</div>
        {targets.map((t) => (
          <button key={t.id} className="menu-item" onClick={() => add("relation", { relation: { target: t.id, reversePropId: null } })}>
            <GitMerge size={14} /> {t.id === c.id ? `${t.name} (this database)` : t.name}
          </button>
        ))}
        <span className="db-setting">Show on the other side too <Switch checked={twoWay} onChange={setTwoWay} label="Two-way relation" /></span>
        <div className="menu-label">Base</div>
        {(["tasks", "pages", "projects"] as BuiltinTarget[]).map((t) => (
          <button key={t} className="menu-item" onClick={() => add("relation", { relation: { target: t, reversePropId: null } })}><GitMerge size={14} /> {BUILTIN_LABEL[t]}</button>
        ))}
      </div>
    );
  }
  return (
    <div className="db-prop-panel">
      <input autoFocus className="input" placeholder="Property name" value={name} aria-label="New property name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") add("text");
      }} />
      <div className="db-type-grid">
        {ADDABLE_TYPES.map((t) => (
          <button key={t} className="menu-item" onClick={() => (t === "relation" ? setStep("relation") : add(t))}>
            <PropIcon type={t} /> {PROPERTY_TYPES[t].label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AddPropertyButton({ c, onAdded, viewId, label }: { c: Collection; onAdded?: (p: PropertyDef) => void; viewId?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button className="db-add-prop" aria-label="Add property">
          <Plus size={14} strokeWidth={2} />{label && <span>{label}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu db-popover db-prop-popover" align="end" sideOffset={4} collisionPadding={8} onKeyDown={(e) => e.stopPropagation()}>
          <AddPropertyPanel c={c} viewId={viewId} onAdded={(p) => (setOpen(false), onAdded?.(p))} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
