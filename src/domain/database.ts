import type {
  AggregateFn, BuiltinTarget, Collection, DbRecord, FilterOp, FilterRule, Id, PropertyDef, PropertyType, RecordValues, RollupFn, SelectOption, ViewDef, ViewType,
} from "./types";
import { compareF, compile, evaluate, FormulaError, isEmptyValue, toNum, toStr, type FValue } from "./formula";
import { addDays, today as todayStr, toLocalDate } from "./dates";
import { startOfWeek } from "./calendar";
import { newId } from "./ids";

/**
 * Custom databases: pure helpers. Records store raw values by property id; this
 * module resolves computed values (formula, rollup, created/modified time),
 * converts between types, and runs a view's filter → sort → group pipeline.
 */

// ---- Property catalogue ---------------------------------------------------

export interface TypeInfo {
  label: string;
  /** Not editable: computed from other data. */
  computed?: boolean;
  groupable?: boolean;
  /** Has a single date (calendar/timeline). */
  dated?: boolean;
  numeric?: boolean;
}

export const PROPERTY_TYPES: Record<PropertyType, TypeInfo> = {
  title: { label: "Title" },
  text: { label: "Text" },
  number: { label: "Number", numeric: true },
  currency: { label: "Currency", numeric: true },
  date: { label: "Date", dated: true, groupable: true },
  dateRange: { label: "Date range", dated: true },
  checkbox: { label: "Checkbox", groupable: true },
  select: { label: "Select", groupable: true },
  multiSelect: { label: "Multi-select", groupable: true },
  status: { label: "Status", groupable: true },
  rating: { label: "Rating", numeric: true, groupable: true },
  url: { label: "URL" },
  email: { label: "Email" },
  person: { label: "Person", groupable: true },
  file: { label: "Files" },
  relation: { label: "Relation", groupable: true },
  rollup: { label: "Rollup", computed: true },
  formula: { label: "Formula", computed: true, groupable: true },
  progress: { label: "Progress", numeric: true },
  createdTime: { label: "Created time", computed: true, dated: true, groupable: true },
  modifiedTime: { label: "Edited time", computed: true, dated: true, groupable: true },
};

/** Types offered when adding a property (title is fixed, one per collection). */
export const ADDABLE_TYPES: PropertyType[] = [
  "text", "number", "currency", "select", "multiSelect", "status", "date", "dateRange", "checkbox", "rating", "progress",
  "url", "email", "person", "file", "relation", "rollup", "formula", "createdTime", "modifiedTime",
];

export const OPTION_COLORS = ["#8a8a96", "#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a", "#7d6e5b"];

export const VIEW_TYPES: Array<{ type: ViewType; label: string }> = [
  { type: "table", label: "Table" },
  { type: "board", label: "Board" },
  { type: "list", label: "List" },
  { type: "gallery", label: "Gallery" },
  { type: "calendar", label: "Calendar" },
  { type: "timeline", label: "Timeline" },
  { type: "chart", label: "Chart" },
  { type: "tree", label: "Tree" },
];

export const BUILTIN_LABEL: Record<BuiltinTarget, string> = { tasks: "Tasks", pages: "Pages", projects: "Projects" };

/** Fields of built-in records that rollups can read. */
export const BUILTIN_FIELDS: Record<BuiltinTarget, Array<{ id: string; name: string; type: PropertyType }>> = {
  tasks: [
    { id: "title", name: "Title", type: "text" },
    { id: "done", name: "Done", type: "checkbox" },
    { id: "status", name: "Status", type: "text" },
    { id: "dueDate", name: "Due date", type: "date" },
    { id: "estimateMin", name: "Estimate (min)", type: "number" },
  ],
  pages: [{ id: "title", name: "Title", type: "text" }],
  projects: [
    { id: "title", name: "Name", type: "text" },
    { id: "status", name: "Status", type: "text" },
    { id: "targetDate", name: "Target date", type: "date" },
  ],
};

export const isBuiltin = (t: string): t is BuiltinTarget => t === "tasks" || t === "pages" || t === "projects";

export const STATUS_DEFAULTS = (): SelectOption[] => [
  { id: newId(), name: "Not started", color: OPTION_COLORS[0]!, group: "todo" },
  { id: newId(), name: "In progress", color: OPTION_COLORS[1]!, group: "doing" },
  { id: newId(), name: "Done", color: OPTION_COLORS[2]!, group: "done" },
];

export function newProperty(type: PropertyType, name: string, extra: Partial<PropertyDef> = {}): PropertyDef {
  const p: PropertyDef = { id: newId(), name, type };
  if (type === "select" || type === "multiSelect") p.options = [];
  if (type === "status") p.options = STATUS_DEFAULTS();
  if (type === "rating") p.max = 5;
  if (type === "progress") p.max = 100;
  if (type === "currency") (p.currency = "USD"), (p.decimals = 2);
  if (type === "formula") p.formula = "";
  if (type === "rollup") p.rollup = { relationPropId: "", targetPropId: null, fn: "count" };
  return { ...p, ...extra };
}

export function newView(type: ViewType, c: Pick<Collection, "properties">, name?: string): ViewDef {
  const props = c.properties;
  const firstOf = (pred: (p: PropertyDef) => boolean) => props.find(pred)?.id ?? null;
  const v: ViewDef = {
    id: newId(),
    name: name ?? VIEW_TYPES.find((t) => t.type === type)!.label,
    type,
    filters: [],
    filterMode: "and",
    sorts: [],
    groupBy: null,
    visible: props.filter((p) => p.type !== "title").slice(0, type === "table" ? 12 : 3).map((p) => p.id),
    widths: {},
    aggregates: {},
    formats: [],
  };
  if (type === "board") v.groupBy = firstOf((p) => p.type === "status") ?? firstOf((p) => p.type === "select");
  if (type === "calendar" || type === "timeline") {
    v.datePropId = firstOf((p) => p.type === "date" || p.type === "dateRange") ?? firstOf((p) => p.type === "createdTime");
    if (type === "timeline") v.endPropId = null;
  }
  if (type === "gallery") v.coverPropId = firstOf((p) => p.type === "file");
  if (type === "tree") v.parentPropId = firstOf((p) => p.type === "relation" && p.relation?.target === (c as Collection).id);
  if (type === "chart") v.chart = { kind: "bar", xPropId: firstOf((p) => !!PROPERTY_TYPES[p.type].groupable && p.type !== "date"), fn: "count", yPropId: null };
  return v;
}

export const titleProp = (c: Pick<Collection, "properties">) => c.properties.find((p) => p.type === "title") ?? c.properties[0]!;
export const recordTitle = (c: Pick<Collection, "properties">, r: Pick<DbRecord, "values">) => {
  const v = r.values[titleProp(c).id];
  return typeof v === "string" ? v : "";
};

// ---- Value context --------------------------------------------------------

export interface BuiltinRecord {
  title: string;
  [field: string]: unknown;
}

export interface DbContext {
  collections: Map<Id, Collection>;
  records: Map<Id, DbRecord>;
  builtin: (target: BuiltinTarget, id: Id) => BuiltinRecord | undefined;
  now: Date;
}

export type DateRange = { start: string | null; end: string | null };

export interface Resolver {
  /** Raw value for stored types, computed value (FValue) for formula/rollup/times. */
  value: (r: DbRecord, p: PropertyDef) => unknown;
  /** Value as the formula engine sees it. */
  fvalue: (r: DbRecord, p: PropertyDef) => FValue;
  /** Formula/rollup error for this record, if any. */
  error: (r: DbRecord, p: PropertyDef) => string | null;
  text: (r: DbRecord, p: PropertyDef) => string;
  ctx: DbContext;
}

const asDate = (s: unknown): Date | null => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const [d, t] = s.split("T");
  const [y, m, dd] = d!.split("-").map(Number);
  const [hh, mm] = (t ?? "0:0").split(":").map(Number);
  return new Date(y!, m! - 1, dd!, hh || 0, mm || 0);
};

export const optionById = (p: PropertyDef, id: unknown) => (typeof id === "string" ? p.options?.find((o) => o.id === id) : undefined);

export function relationTitle(ctx: DbContext, target: Id | BuiltinTarget, id: Id): string {
  if (isBuiltin(target)) return ctx.builtin(target, id)?.title ?? "";
  const r = ctx.records.get(id);
  const c = r && ctx.collections.get(r.collectionId);
  return c && r && !r.deletedAt ? recordTitle(c, r) : "";
}

/** Ids in a relation value that still point at live records. */
export function liveRelationIds(ctx: DbContext, p: PropertyDef, v: unknown): Id[] {
  if (!Array.isArray(v) || !p.relation) return [];
  const t = p.relation.target;
  return (v as Id[]).filter((id) => {
    if (isBuiltin(t)) return !!ctx.builtin(t, id);
    const r = ctx.records.get(id);
    return !!r && !r.deletedAt && ctx.collections.has(r.collectionId);
  });
}

/**
 * Builds a memoising value resolver. Formulas may read other formulas and rollups;
 * cycles resolve to an error instead of recursing forever.
 */
export function createResolver(ctx: DbContext): Resolver {
  const memo = new Map<string, { v: unknown; err: string | null }>();
  const active = new Set<string>();

  const stored = (r: DbRecord, p: PropertyDef): FValue => {
    const v = r.values[p.id];
    switch (p.type) {
      case "title": case "text": case "url": case "email": return typeof v === "string" ? v : "";
      case "number": case "rating": case "progress": return typeof v === "number" ? v : null;
      case "currency": return typeof v === "number" ? v / 10 ** (p.decimals ?? 2) : null;
      case "checkbox": return v === true;
      case "date": return asDate(v);
      case "dateRange": {
        const dr = v as DateRange | null;
        return dr ? [asDate(dr.start), asDate(dr.end)].filter((x): x is Date => !!x) : [];
      }
      case "select": case "status": return optionById(p, v)?.name ?? "";
      case "multiSelect": return Array.isArray(v) ? v.map((id) => optionById(p, id)?.name ?? "").filter(Boolean) : [];
      case "person": return Array.isArray(v) ? (v as string[]) : [];
      case "file": return Array.isArray(v) ? (v as Array<{ name: string }>).map((f) => f.name) : [];
      case "relation": return liveRelationIds(ctx, p, v).map((id) => relationTitle(ctx, p.relation!.target, id));
      case "createdTime": return new Date(r.createdAt);
      case "modifiedTime": return new Date(r.updatedAt);
      default: return null;
    }
  };

  const compute = (r: DbRecord, p: PropertyDef): { v: unknown; err: string | null } => {
    const key = `${r.id}:${p.id}`;
    const hit = memo.get(key);
    if (hit) return hit;
    if (active.has(key)) return { v: null, err: "Formula refers to itself" };
    active.add(key);
    let out: { v: unknown; err: string | null };
    try {
      out = p.type === "formula" ? runFormula(r, p) : rollup(r, p);
    } catch (e) {
      out = { v: null, err: e instanceof Error ? e.message : String(e) };
    } finally {
      active.delete(key);
    }
    memo.set(key, out);
    return out;
  };

  const collectionOf = (r: DbRecord) => ctx.collections.get(r.collectionId);

  const runFormula = (r: DbRecord, p: PropertyDef) => {
    const src = (p.formula ?? "").trim();
    if (!src) return { v: null, err: null };
    const ast = compile(src);
    if (ast instanceof FormulaError) return { v: null, err: ast.message };
    const c = collectionOf(r);
    let innerErr: string | null = null;
    const v = evaluate(ast, {
      now: () => ctx.now,
      prop: (name) => {
        const target = c?.properties.find((x) => x.name === name) ?? c?.properties.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!target) throw new FormulaError(`No property named "${name}"`);
        if (target.type === "formula" || target.type === "rollup") {
          const res = compute(r, target);
          if (res.err) innerErr = `${name}: ${res.err}`;
          return res.v as FValue;
        }
        return stored(r, target);
      },
    });
    return { v, err: innerErr };
  };

  const rollup = (r: DbRecord, p: PropertyDef) => {
    const cfg = p.rollup;
    const c = collectionOf(r);
    const rel = cfg && c?.properties.find((x) => x.id === cfg.relationPropId);
    if (!cfg || !rel?.relation) return { v: null, err: cfg?.relationPropId ? "Relation property was removed" : null };
    const ids = liveRelationIds(ctx, rel, r.values[rel.id]);
    const target = rel.relation.target;
    let type: PropertyType = "text";
    let vals: FValue[];
    if (isBuiltin(target)) {
      const field = BUILTIN_FIELDS[target].find((f) => f.id === (cfg.targetPropId ?? "title")) ?? BUILTIN_FIELDS[target][0]!;
      type = field.type;
      vals = ids.map((id) => {
        const b = ctx.builtin(target, id);
        const raw = b?.[field.id];
        return field.type === "date" ? asDate(raw) : (raw ?? null) as FValue;
      });
    } else {
      const tc = ctx.collections.get(target);
      const tp = tc?.properties.find((x) => x.id === cfg.targetPropId) ?? (tc && titleProp(tc));
      if (!tc || !tp) return { v: null, err: "Related database was removed" };
      type = tp.type === "formula" ? "text" : tp.type;
      vals = ids.map((id) => {
        const tr = ctx.records.get(id)!;
        return tp.type === "formula" || tp.type === "rollup" ? (compute(tr, tp).v as FValue) : stored(tr, tp);
      });
    }
    return { v: aggregateValues(cfg.fn, vals, type), err: null };
  };

  const value = (r: DbRecord, p: PropertyDef): unknown => {
    if (p.type === "formula" || p.type === "rollup") return compute(r, p).v;
    if (p.type === "createdTime") return r.createdAt;
    if (p.type === "modifiedTime") return r.updatedAt;
    return r.values[p.id];
  };
  const fvalue = (r: DbRecord, p: PropertyDef): FValue => (p.type === "formula" || p.type === "rollup" ? (compute(r, p).v as FValue) : stored(r, p));
  const error = (r: DbRecord, p: PropertyDef) => (p.type === "formula" || p.type === "rollup" ? compute(r, p).err : null);
  const text = (r: DbRecord, p: PropertyDef) => formatValue(p, value(r, p), ctx);
  return { value, fvalue, error, text, ctx };
}

// ---- Aggregation (rollups and view footers) ------------------------------

export const ROLLUP_FNS: Array<{ fn: RollupFn; label: string; numeric?: boolean; check?: boolean; date?: boolean }> = [
  { fn: "showOriginal", label: "Show original" },
  { fn: "count", label: "Count all" },
  { fn: "countValues", label: "Count values" },
  { fn: "countUnique", label: "Count unique" },
  { fn: "empty", label: "Count empty" },
  { fn: "notEmpty", label: "Count not empty" },
  { fn: "percentEmpty", label: "Percent empty" },
  { fn: "percentNotEmpty", label: "Percent not empty" },
  { fn: "sum", label: "Sum", numeric: true },
  { fn: "average", label: "Average", numeric: true },
  { fn: "median", label: "Median", numeric: true },
  { fn: "min", label: "Min", numeric: true },
  { fn: "max", label: "Max", numeric: true },
  { fn: "range", label: "Range", numeric: true },
  { fn: "earliest", label: "Earliest date", date: true },
  { fn: "latest", label: "Latest date", date: true },
  { fn: "checked", label: "Checked", check: true },
  { fn: "unchecked", label: "Unchecked", check: true },
  { fn: "percentChecked", label: "Percent checked", check: true },
];

export const aggregateLabel = (fn: AggregateFn) => (fn === "none" ? "None" : ROLLUP_FNS.find((f) => f.fn === fn)?.label ?? fn);

/** Aggregates formula-style values. Percentages come back as 0–1 ratios. */
export function aggregateValues(fn: RollupFn | AggregateFn, vals: FValue[], _type?: PropertyType): FValue {
  const flat = vals.flatMap((v) => (Array.isArray(v) ? (v.length ? v : [null]) : [v]));
  const filled = flat.filter((v) => !isEmptyValue(v) && v !== false);
  const numbers = vals.filter((v) => !isEmptyValue(v) && !Array.isArray(v)).map(toNum).filter((n) => Number.isFinite(n));
  switch (fn) {
    case "none": return null;
    case "showOriginal": return vals.flatMap((v) => (Array.isArray(v) ? v : isEmptyValue(v) ? [] : [v]));
    case "count": return vals.length;
    case "countValues": return filled.length;
    case "countUnique": return new Set(filled.map(toStr)).size;
    case "empty": return vals.filter((v) => isEmptyValue(v) || v === false).length;
    case "notEmpty": return vals.filter((v) => !isEmptyValue(v) && v !== false).length;
    case "percentEmpty": return vals.length ? vals.filter((v) => isEmptyValue(v) || v === false).length / vals.length : null;
    case "percentNotEmpty": return vals.length ? vals.filter((v) => !isEmptyValue(v) && v !== false).length / vals.length : null;
    case "sum": return numbers.reduce((s, n) => s + n, 0);
    case "average": return numbers.length ? numbers.reduce((s, n) => s + n, 0) / numbers.length : null;
    case "median": {
      if (!numbers.length) return null;
      const s = [...numbers].sort((a, b) => a - b);
      const m = s.length >> 1;
      return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
    }
    case "min": return numbers.length ? Math.min(...numbers) : null;
    case "max": return numbers.length ? Math.max(...numbers) : null;
    case "range": return numbers.length ? Math.max(...numbers) - Math.min(...numbers) : null;
    case "earliest": case "latest": {
      const ds = flat.filter((v): v is Date => v instanceof Date).sort((a, b) => a.getTime() - b.getTime());
      return (fn === "earliest" ? ds[0] : ds.at(-1)) ?? null;
    }
    case "checked": return vals.filter((v) => v === true).length;
    case "unchecked": return vals.filter((v) => v !== true).length;
    case "percentChecked": return vals.length ? vals.filter((v) => v === true).length / vals.length : null;
  }
}

/** Aggregates that make sense for a property type. */
export function aggregatesFor(type: PropertyType): AggregateFn[] {
  const base: AggregateFn[] = ["none", "count", "countValues", "countUnique", "empty", "notEmpty", "percentEmpty", "percentNotEmpty"];
  if (PROPERTY_TYPES[type].numeric || type === "formula" || type === "rollup") base.push("sum", "average", "median", "min", "max", "range");
  if (PROPERTY_TYPES[type].dated) base.push("earliest", "latest");
  if (type === "checkbox") return ["none", "count", "checked", "unchecked", "percentChecked"];
  return base;
}

export const isPercentAgg = (fn: AggregateFn | RollupFn) => fn === "percentEmpty" || fn === "percentNotEmpty" || fn === "percentChecked";

// ---- Formatting -------------------------------------------------------------

const currencyFmt = new Map<string, Intl.NumberFormat>();
export function formatCurrency(minor: number, code = "USD", decimals = 2) {
  const key = `${code}:${decimals}`;
  let f = currencyFmt.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, { style: "currency", currency: code, minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    } catch {
      f = new Intl.NumberFormat(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    currencyFmt.set(key, f);
  }
  return f.format(minor / 10 ** decimals);
}

const numberFmt = new Map<string, Intl.NumberFormat>();
const nf = (min: number, max: number) => {
  const key = `${min}:${max}`;
  let f = numberFmt.get(key);
  if (!f) numberFmt.set(key, (f = new Intl.NumberFormat(undefined, { minimumFractionDigits: min, maximumFractionDigits: max })));
  return f;
};

export function formatNumber(n: number, p: Pick<PropertyDef, "decimals" | "numberFormat">) {
  if (p.numberFormat === "percent") return `${nf(0, p.decimals ?? 0).format(n * 100)}%`;
  return nf(p.decimals ?? 0, p.decimals ?? 10).format(n);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatDateValue(s: string | null | undefined): string {
  if (!s) return "";
  const d = asDate(s);
  if (!d) return s;
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  return s.includes("T") ? `${date} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : date;
}

const tsToString = (ts: number) => {
  const d = new Date(ts);
  return `${toLocalDate(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Human-readable text for any value (cells, CSV, search, group labels). */
export function formatValue(p: PropertyDef, v: unknown, ctx: DbContext | null): string {
  switch (p.type) {
    case "title": case "text": case "url": case "email": return typeof v === "string" ? v : "";
    case "number": return typeof v === "number" ? formatNumber(v, p) : "";
    case "currency": return typeof v === "number" ? formatCurrency(v, p.currency, p.decimals ?? 2) : "";
    case "progress": return typeof v === "number" ? `${Math.round((v / (p.max || 100)) * 100)}%` : "";
    case "rating": return typeof v === "number" && v > 0 ? `${v}/${p.max ?? 5}` : "";
    case "checkbox": return v === true ? "Yes" : "No";
    case "date": return formatDateValue(v as string);
    case "dateRange": {
      const r = v as DateRange | null;
      if (!r || (!r.start && !r.end)) return "";
      return `${formatDateValue(r.start)} → ${formatDateValue(r.end)}`;
    }
    case "select": case "status": return optionById(p, v)?.name ?? "";
    case "multiSelect": return Array.isArray(v) ? v.map((id) => optionById(p, id)?.name).filter(Boolean).join(", ") : "";
    case "person": return Array.isArray(v) ? v.join(", ") : "";
    case "file": return Array.isArray(v) ? (v as Array<{ name: string }>).map((f) => f.name).join(", ") : "";
    case "relation": return ctx ? liveRelationIds(ctx, p, v).map((id) => relationTitle(ctx, p.relation!.target, id) || "Untitled").join(", ") : "";
    case "createdTime": case "modifiedTime": return typeof v === "number" ? formatDateValue(tsToString(v)) : "";
    case "rollup": {
      if (v instanceof Date) return formatDateValue(toLocalDate(v));
      if (typeof v === "number" && p.rollup && isPercentAgg(p.rollup.fn)) return `${Math.round(v * 100)}%`;
      if (typeof v === "number") return formatNumber(v, { decimals: Number.isInteger(v) ? 0 : 2 });
      return Array.isArray(v) ? v.map((x) => (x instanceof Date ? formatDateValue(toLocalDate(x)) : toStr(x))).join(", ") : toStr(v as FValue);
    }
    case "formula": {
      if (v instanceof Date) return formatDateValue(v.getHours() || v.getMinutes() ? tsToString(v.getTime()) : toLocalDate(v));
      if (typeof v === "number") return formatNumber(v, { decimals: p.decimals ?? (Number.isInteger(v) ? 0 : 2), numberFormat: p.numberFormat });
      if (typeof v === "boolean") return v ? "Yes" : "No";
      return toStr(v as FValue);
    }
  }
}

// ---- Parsing (CSV import, paste) ------------------------------------------

const DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/;
const SLASH_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/\S+$/i;
const TRUE = new Set(["true", "yes", "y", "1", "x", "✓", "checked", "done"]);
const FALSE = new Set(["false", "no", "n", "0", "", "unchecked"]);

export function parseNumber(s: string): number | null {
  const t = s.trim().replace(/[\s,]/g, "").replace(/^[^\d.-]+/, "").replace(/%$/, "");
  if (!t || !/^-?\d*\.?\d+(e[+-]?\d+)?$/i.test(t)) return null;
  return Number(t);
}

export function parseDate(s: string): string | null {
  const t = s.trim();
  const m = DATE_RE.exec(t);
  const pad = (n: string | number) => String(n).padStart(2, "0");
  if (m) {
    const base = `${m[1]}-${pad(m[2]!)}-${pad(m[3]!)}`;
    return m[4] ? `${base}T${pad(m[4])}:${m[5]}` : base;
  }
  const sm = SLASH_DATE.exec(t);
  // Ambiguous d/m vs m/d: treat as month/day unless the first part can't be a month.
  if (sm) return Number(sm[1]) > 12 ? `${sm[3]}-${pad(sm[2]!)}-${pad(sm[1]!)}` : `${sm[3]}-${pad(sm[1]!)}-${pad(sm[2]!)}`;
  return null;
}

/** Guesses a property type from sample column values. */
export function inferType(values: string[]): PropertyType {
  const vals = values.map((v) => v.trim()).filter(Boolean);
  if (!vals.length) return "text";
  const all = (pred: (s: string) => boolean) => vals.every(pred);
  if (all((s) => TRUE.has(s.toLowerCase()) || FALSE.has(s.toLowerCase())) && new Set(vals.map((s) => s.toLowerCase())).size <= 2) return "checkbox";
  if (all((s) => parseNumber(s) !== null && !/^\d{4}-\d/.test(s))) return /^[$€£¥]/.test(vals[0]!) ? "currency" : "number";
  if (all((s) => parseDate(s) !== null)) return "date";
  if (all((s) => EMAIL_RE.test(s))) return "email";
  if (all((s) => URL_RE.test(s))) return "url";
  const unique = new Set(vals);
  if (vals.some((s) => s.includes(";")) && unique.size > 1) return "multiSelect";
  if (unique.size <= Math.max(2, Math.min(24, vals.length / 3)) && [...unique].every((s) => s.length <= 40)) return "select";
  return "text";
}

/**
 * Converts text into a stored value. Select types may add options (returned so the
 * caller can save the property). Returns undefined for computed types.
 */
export function parseInput(p: PropertyDef, text: string, ctx?: DbContext | null): { value: unknown; options?: SelectOption[] } | undefined {
  const s = text.trim();
  switch (p.type) {
    case "title": case "text": case "url": case "email": return { value: text };
    case "number": case "progress": case "rating": {
      const n = parseNumber(s);
      if (n !== null && p.type === "rating") return { value: Math.max(0, Math.min(p.max ?? 5, Math.round(n))) || null };
      return { value: n !== null && p.numberFormat === "percent" && s.endsWith("%") ? n / 100 : n };
    }
    case "currency": {
      const n = parseNumber(s);
      return { value: n === null ? null : Math.round(n * 10 ** (p.decimals ?? 2)) };
    }
    case "checkbox": return { value: TRUE.has(s.toLowerCase()) };
    case "date": return { value: parseDate(s) };
    case "dateRange": {
      const [a, b] = s.split(/\s*(?:→|->|–| to )\s*/);
      const start = a ? parseDate(a) : null;
      return { value: start ? { start, end: (b && parseDate(b)) || start } : null };
    }
    case "select": case "status": case "multiSelect": {
      const names = p.type === "multiSelect" ? s.split(/\s*[;,]\s*/).filter(Boolean) : s ? [s] : [];
      const options = [...(p.options ?? [])];
      const ids: Id[] = [];
      for (const n of names) {
        let o = options.find((x) => x.name.toLowerCase() === n.toLowerCase());
        if (!o) {
          o = { id: newId(), name: n, color: OPTION_COLORS[options.length % OPTION_COLORS.length]!, ...(p.type === "status" ? { group: "todo" as const } : {}) };
          options.push(o);
        }
        ids.push(o.id);
      }
      const added = options.length !== (p.options ?? []).length ? options : undefined;
      return { value: p.type === "multiSelect" ? ids : (ids[0] ?? null), options: added };
    }
    case "person": return { value: s.split(/\s*[;,]\s*/).filter(Boolean) };
    case "relation": {
      if (!ctx || !p.relation) return { value: [] };
      const target = p.relation.target;
      const names = s.split(/\s*[;,]\s*/).filter(Boolean).map((n) => n.toLowerCase());
      const out: Id[] = [];
      if (!isBuiltin(target)) {
        const c = ctx.collections.get(target);
        if (c) for (const r of ctx.records.values()) if (r.collectionId === target && !r.deletedAt && names.includes(recordTitle(c, r).toLowerCase())) out.push(r.id);
      }
      return { value: out };
    }
    default: return undefined;
  }
}

// ---- Filtering --------------------------------------------------------------

export const OP_LABEL: Record<FilterOp, string> = {
  is: "is", isNot: "is not", contains: "contains", notContains: "does not contain", startsWith: "starts with", endsWith: "ends with",
  eq: "=", neq: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤",
  before: "is before", after: "is after", onOrBefore: "is on or before", onOrAfter: "is on or after",
  pastDays: "is within past days", nextDays: "is within next days", thisWeek: "is this week", thisMonth: "is this month",
  isEmpty: "is empty", isNotEmpty: "is not empty", checked: "is checked", unchecked: "is unchecked",
  hasAny: "has any of", hasAll: "has all of", hasNone: "has none of",
};

/** Ops that don't take a value. */
export const NO_VALUE_OPS: FilterOp[] = ["isEmpty", "isNotEmpty", "checked", "unchecked", "thisWeek", "thisMonth"];

export function opsFor(p: PropertyDef): FilterOp[] {
  switch (p.type) {
    case "checkbox": return ["checked", "unchecked"];
    case "number": case "currency": case "rating": case "progress": return ["eq", "neq", "gt", "gte", "lt", "lte", "isEmpty", "isNotEmpty"];
    case "date": case "dateRange": case "createdTime": case "modifiedTime":
      return ["is", "before", "after", "onOrBefore", "onOrAfter", "pastDays", "nextDays", "thisWeek", "thisMonth", "isEmpty", "isNotEmpty"];
    case "select": case "status": return ["is", "isNot", "hasAny", "hasNone", "isEmpty", "isNotEmpty"];
    case "multiSelect": return ["hasAny", "hasAll", "hasNone", "isEmpty", "isNotEmpty"];
    case "relation": case "person": case "file": return ["contains", "notContains", "isEmpty", "isNotEmpty"];
    case "formula": case "rollup": return ["contains", "notContains", "is", "isNot", "eq", "neq", "gt", "gte", "lt", "lte", "checked", "unchecked", "isEmpty", "isNotEmpty"];
    default: return ["contains", "notContains", "is", "isNot", "startsWith", "endsWith", "isEmpty", "isNotEmpty"];
  }
}

const dateKey = (p: PropertyDef, v: unknown): string | null => {
  if (p.type === "createdTime" || p.type === "modifiedTime") return typeof v === "number" ? toLocalDate(new Date(v)) : null;
  if (p.type === "dateRange") return (v as DateRange | null)?.start?.slice(0, 10) ?? null;
  if (v instanceof Date) return toLocalDate(v);
  return typeof v === "string" && v ? v.slice(0, 10) : null;
};

export function matchRule(rule: FilterRule, p: PropertyDef, res: Resolver, r: DbRecord, todayDate = todayStr()): boolean {
  const raw = res.value(r, p);
  const op = rule.op;
  const rv = rule.value;
  if (op === "isEmpty" || op === "isNotEmpty") {
    const fv = res.fvalue(r, p);
    const empty = p.type === "checkbox" ? false : p.type === "dateRange" ? !(raw as DateRange | null)?.start : isEmptyValue(fv);
    return op === "isEmpty" ? empty : !empty;
  }
  if (op === "checked" || op === "unchecked") {
    const on = p.type === "checkbox" ? raw === true : res.fvalue(r, p) === true;
    return op === "checked" ? on : !on;
  }
  // Select-type option matching.
  if (p.type === "select" || p.type === "status" || p.type === "multiSelect") {
    const have = Array.isArray(raw) ? (raw as Id[]) : raw ? [raw as Id] : [];
    const want = Array.isArray(rv) ? (rv as Id[]) : rv ? [rv as Id] : [];
    if (!want.length) return true;
    if (op === "is") return have.length === 1 && have[0] === want[0];
    if (op === "isNot") return !have.includes(want[0]!);
    if (op === "hasAny") return have.some((h) => want.includes(h));
    if (op === "hasAll") return want.every((w) => have.includes(w));
    if (op === "hasNone") return !have.some((h) => want.includes(h));
  }
  if (PROPERTY_TYPES[p.type].dated || (p.type === "formula" && res.fvalue(r, p) instanceof Date)) {
    const d = dateKey(p, p.type === "formula" ? res.fvalue(r, p) : raw);
    if (!d) return false;
    const target = typeof rv === "string" ? rv.slice(0, 10) : "";
    switch (op) {
      case "is": return d === target;
      case "before": return d < target;
      case "after": return d > target;
      case "onOrBefore": return d <= target;
      case "onOrAfter": return d >= target;
      case "pastDays": return d <= todayDate && d >= addDays(todayDate, -Math.abs(toNum(rv as FValue) || 0));
      case "nextDays": return d >= todayDate && d <= addDays(todayDate, Math.abs(toNum(rv as FValue) || 0));
      case "thisWeek": {
        const s = startOfWeek(todayDate);
        return d >= s && d <= addDays(s, 6);
      }
      case "thisMonth": return d.slice(0, 7) === todayDate.slice(0, 7);
    }
  }
  if (rv === undefined || rv === null || rv === "") return true; // incomplete rule
  const fv = res.fvalue(r, p);
  if (["eq", "neq", "gt", "gte", "lt", "lte"].includes(op)) {
    if (isEmptyValue(fv)) return op === "neq";
    let n = toNum(fv);
    let want = toNum(rv as FValue);
    if (p.type === "currency") n = Math.round(n * 1e6), want = Math.round(want * 1e6);
    switch (op) {
      case "eq": return n === want;
      case "neq": return n !== want;
      case "gt": return n > want;
      case "gte": return n >= want;
      case "lt": return n < want;
      case "lte": return n <= want;
    }
  }
  const hay = (Array.isArray(fv) ? fv.map(toStr) : [toStr(fv)]).map((s) => s.toLowerCase());
  const needle = toStr(rv as FValue).toLowerCase();
  switch (op) {
    case "contains": return hay.some((h) => h.includes(needle));
    case "notContains": return !hay.some((h) => h.includes(needle));
    case "is": return hay.length === 1 ? hay[0] === needle : hay.includes(needle);
    case "isNot": return !hay.includes(needle);
    case "startsWith": return hay.some((h) => h.startsWith(needle));
    case "endsWith": return hay.some((h) => h.endsWith(needle));
  }
  return true;
}

// ---- Sorting ----------------------------------------------------------------

/** A sortable key: numbers, strings or null (empties sort last either way). */
export function sortKey(p: PropertyDef, res: Resolver, r: DbRecord): number | string | null {
  const raw = res.value(r, p);
  switch (p.type) {
    case "number": case "currency": case "rating": case "progress": return typeof raw === "number" ? raw : null;
    case "checkbox": return raw === true ? 1 : 0;
    case "createdTime": case "modifiedTime": return raw as number;
    case "date": return typeof raw === "string" && raw ? raw : null;
    case "dateRange": return (raw as DateRange | null)?.start ?? null;
    case "select": case "status": {
      const i = p.options?.findIndex((o) => o.id === raw) ?? -1;
      return i < 0 ? null : i;
    }
    case "formula": case "rollup": {
      const v = res.fvalue(r, p);
      if (isEmptyValue(v)) return null;
      if (typeof v === "number") return v;
      if (v instanceof Date) return v.getTime();
      if (typeof v === "boolean") return v ? 1 : 0;
      return toStr(v).toLowerCase();
    }
    default: {
      const t = res.text(r, p);
      return t ? t.toLowerCase() : null;
    }
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function compareKeys(a: number | string | null, b: number | string | null): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

// ---- Grouping ---------------------------------------------------------------

export interface GroupDef {
  key: string;
  label: string;
  color?: string;
  /** The value assigned to a record dropped into this group (board). */
  value: unknown;
}

const NONE = "__none";

/** Group keys a record falls into (multi-value properties put it in several). */
export function groupKeysOf(p: PropertyDef, res: Resolver, r: DbRecord): string[] {
  const raw = res.value(r, p);
  switch (p.type) {
    case "select": case "status": return [optionById(p, raw) ? (raw as string) : NONE];
    case "multiSelect": {
      const ids = Array.isArray(raw) ? (raw as Id[]).filter((id) => optionById(p, id)) : [];
      return ids.length ? ids : [NONE];
    }
    case "checkbox": return [raw === true ? "true" : "false"];
    case "person": return Array.isArray(raw) && raw.length ? (raw as string[]) : [NONE];
    case "relation": {
      const ids = liveRelationIds(res.ctx, p, raw);
      return ids.length ? ids : [NONE];
    }
    case "rating": return [typeof raw === "number" && raw > 0 ? String(raw) : NONE];
    case "date": return [typeof raw === "string" && raw ? raw.slice(0, 7) : NONE];
    case "createdTime": case "modifiedTime": return [toLocalDate(new Date(raw as number)).slice(0, 7)];
    default: {
      const t = res.text(r, p);
      return [t || NONE];
    }
  }
}

/** Ordered groups for a property, including empty option groups so boards show every column. */
export function groupsFor(p: PropertyDef, keys: Set<string>, res: Resolver): GroupDef[] {
  const none: GroupDef = { key: NONE, label: `No ${p.name.toLowerCase()}`, value: p.type === "multiSelect" || p.type === "person" || p.type === "relation" ? [] : null };
  if (p.type === "select" || p.type === "status" || p.type === "multiSelect") {
    const opts = p.options ?? [];
    return [none, ...opts.map((o) => ({ key: o.id, label: o.name, color: o.color, value: p.type === "multiSelect" ? [o.id] : o.id }))];
  }
  if (p.type === "checkbox") return [{ key: "true", label: "Checked", value: true }, { key: "false", label: "Unchecked", value: false }];
  const out: GroupDef[] = [];
  const sorted = [...keys].filter((k) => k !== NONE).sort((a, b) => (p.type === "rating" ? Number(b) - Number(a) : collator.compare(a, b)));
  for (const k of sorted) {
    if (p.type === "relation") out.push({ key: k, label: relationTitle(res.ctx, p.relation!.target, k) || "Untitled", value: [k] });
    else if (p.type === "person") out.push({ key: k, label: k, value: [k] });
    else if (p.type === "rating") out.push({ key: k, label: "★".repeat(Number(k)), value: Number(k) });
    else if (p.type === "date" || p.type === "createdTime" || p.type === "modifiedTime") {
      const [y, m] = k.split("-");
      out.push({ key: k, label: `${MONTHS[Number(m) - 1]} ${y}`, value: undefined });
    } else out.push({ key: k, label: k, value: undefined });
  }
  return keys.has(NONE) || !out.length ? [none, ...out] : out;
}

// ---- Query pipeline -------------------------------------------------------

export interface QueryResult {
  rows: DbRecord[];
  groups: Array<GroupDef & { rows: DbRecord[] }> | null;
}

/** Text properties a search looks at. Numbers, dates and formulas are left out: formatting 100k of them per keystroke is too slow. */
const SEARCHABLE = new Set<PropertyType>(["title", "text", "url", "email", "select", "status", "multiSelect", "person"]);
const haystacks = new WeakMap<Collection, WeakMap<DbRecord, string>>();

/** Lower-cased searchable text of a record, cached per record object (records are replaced, never mutated). */
export function searchText(c: Collection, r: DbRecord): string {
  let byRecord = haystacks.get(c);
  if (!byRecord) haystacks.set(c, (byRecord = new WeakMap()));
  let s = byRecord.get(r);
  if (s === undefined) {
    const parts: string[] = [];
    for (const p of c.properties) {
      if (!SEARCHABLE.has(p.type)) continue;
      const t = formatValue(p, r.values[p.id], null);
      if (t) parts.push(t);
    }
    s = parts.join("\n").toLowerCase();
    byRecord.set(r, s);
  }
  return s;
}

export function runQuery(c: Collection, view: ViewDef, records: DbRecord[], res: Resolver, opts: { search?: string; today?: string } = {}): QueryResult {
  const props = new Map(c.properties.map((p) => [p.id, p]));
  const rules = view.filters.filter((f) => props.has(f.propId));
  const q = opts.search?.trim().toLowerCase();
  const day = opts.today ?? todayStr();
  let rows = records;
  if (rules.length || q) {
    rows = records.filter((r) => {
      if (q && !searchText(c, r).includes(q)) return false;
      if (!rules.length) return true;
      const test = (f: FilterRule) => matchRule(f, props.get(f.propId)!, res, r, day);
      return view.filterMode === "or" ? rules.some(test) : rules.every(test);
    });
  }
  const sorts = view.sorts.filter((s) => props.has(s.propId));
  if (sorts.length) {
    // Decorate-sort-undecorate: each key is computed once per record.
    const keyed = rows.map((r) => ({ r, k: sorts.map((s) => sortKey(props.get(s.propId)!, res, r)) }));
    keyed.sort((a, b) => {
      for (let i = 0; i < sorts.length; i++) {
        const ka = a.k[i]!;
        const kb = b.k[i]!;
        if (ka === null || kb === null) {
          if (ka !== kb) return ka === null ? 1 : -1; // empties last in both directions
          continue;
        }
        const d = compareKeys(ka, kb);
        if (d) return sorts[i]!.dir === "desc" ? -d : d;
      }
      return a.r.sortKey - b.r.sortKey;
    });
    rows = keyed.map((x) => x.r);
  } else if (rows === records) rows = [...records];
  const gp = view.groupBy ? props.get(view.groupBy) : undefined;
  if (!gp || view.type === "calendar" || view.type === "timeline" || view.type === "chart" || view.type === "gallery" || view.type === "tree") return { rows, groups: null };
  const buckets = new Map<string, DbRecord[]>();
  for (const r of rows) for (const k of groupKeysOf(gp, res, r)) (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(r);
  const defs = groupsFor(gp, new Set(buckets.keys()), res);
  const groups = defs.map((g) => ({ ...g, rows: buckets.get(g.key) ?? [] }));
  // Keep empty option groups only on boards (as drop targets) and when the "No x" group has rows.
  return { rows, groups: view.type === "board" ? groups.filter((g) => g.key !== NONE || g.rows.length) : groups.filter((g) => g.rows.length) };
}

export const NONE_GROUP = NONE;

/** First matching conditional format colour. */
export function rowColor(view: ViewDef, c: Collection, res: Resolver, r: DbRecord): string | undefined {
  for (const f of view.formats) {
    const p = c.properties.find((x) => x.id === f.rule.propId);
    if (p && matchRule(f.rule, p, res, r)) return f.color;
  }
  return undefined;
}

// ---- Records ----------------------------------------------------------------

/** Values a new record gets from the view it was created in, so it stays visible there. */
export function valuesFromFilters(c: Collection, view: ViewDef | undefined): RecordValues {
  const out: RecordValues = {};
  if (!view || view.filterMode === "or") return out;
  for (const f of view.filters) {
    const p = c.properties.find((x) => x.id === f.propId);
    if (!p || PROPERTY_TYPES[p.type].computed) continue;
    if (p.type === "checkbox" && (f.op === "checked" || f.op === "unchecked")) out[p.id] = f.op === "checked";
    else if ((p.type === "select" || p.type === "status") && f.op === "is" && f.value) out[p.id] = f.value;
    else if (p.type === "multiSelect" && (f.op === "hasAny" || f.op === "hasAll") && Array.isArray(f.value)) out[p.id] = f.value;
    else if ((p.type === "text" || p.type === "title") && f.op === "is" && typeof f.value === "string") out[p.id] = f.value;
    else if (p.type === "date" && f.op === "is" && typeof f.value === "string") out[p.id] = f.value;
  }
  return out;
}

/** Converts a stored value when a property changes type. Lossy conversions keep text. */
export function convertValue(from: PropertyDef, to: PropertyDef, v: unknown, ctx: DbContext | null): { value: unknown; options?: SelectOption[] } {
  if (PROPERTY_TYPES[to.type].computed) return { value: undefined };
  if ((from.type === "select" || from.type === "status" || from.type === "multiSelect") && (to.type === "select" || to.type === "status" || to.type === "multiSelect")) {
    const ids = Array.isArray(v) ? (v as Id[]) : v ? [v as Id] : [];
    return { value: to.type === "multiSelect" ? ids : (ids[0] ?? null) };
  }
  if (from.type === "date" && to.type === "dateRange") return { value: typeof v === "string" && v ? { start: v, end: v } : null };
  if (from.type === "dateRange" && to.type === "date") return { value: (v as DateRange | null)?.start ?? null };
  if (from.type === "number" && to.type === "currency") return { value: typeof v === "number" ? Math.round(v * 10 ** (to.decimals ?? 2)) : null };
  if (from.type === "currency" && to.type === "number") return { value: typeof v === "number" ? v / 10 ** (from.decimals ?? 2) : null };
  if (from.type === to.type) return { value: v };
  const text = from.type === "relation" || from.type === "person" || from.type === "multiSelect" ? formatValue(from, v, ctx).replace(/, /g, ";") : formatValue(from, v, ctx);
  return parseInput(to, from.type === "checkbox" ? (v === true ? "true" : "false") : text, ctx) ?? { value: undefined };
}

// ---- CSV ----------------------------------------------------------------------

/** RFC 4180 parser: quoted fields, escaped quotes, CRLF/LF, embedded newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  // Detect a semicolon or tab separator from the first line.
  const firstLine = src.slice(0, src.indexOf("\n") === -1 ? src.length : src.indexOf("\n"));
  const counts = [",", ";", "\t"].map((s) => firstLine.split(s).length);
  const sep = counts[2]! > counts[0]! && counts[2]! >= counts[1]! ? "\t" : counts[1]! > counts[0]! ? ";" : ",";
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') (field += '"'), i++;
        else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === sep) row.push(field), (field = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
    i++;
  }
  if (field !== "" || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

const csvField = (s: string) => {
  // Neutralise spreadsheet formula injection (=, +, -, @ at the start of a cell).
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(header: string[], rows: string[][]): string {
  return [header, ...rows].map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}

/** Raw CSV text for a value: dates stay ISO, numbers stay plain so the file re-imports cleanly. */
export function csvValue(p: PropertyDef, v: unknown, ctx: DbContext): string {
  switch (p.type) {
    case "number": case "progress": case "rating": return typeof v === "number" ? String(v) : "";
    case "currency": return typeof v === "number" ? (v / 10 ** (p.decimals ?? 2)).toFixed(p.decimals ?? 2) : "";
    case "checkbox": return v === true ? "true" : "false";
    case "date": return typeof v === "string" ? v : "";
    case "dateRange": {
      const r = v as DateRange | null;
      return r?.start ? `${r.start} → ${r.end ?? r.start}` : "";
    }
    case "multiSelect": case "person": case "relation": return formatValue(p, v, ctx).split(", ").filter(Boolean).join("; ");
    case "createdTime": case "modifiedTime": return typeof v === "number" ? new Date(v).toISOString() : "";
    case "formula": case "rollup": {
      if (v instanceof Date) return toLocalDate(v);
      if (typeof v === "number") return String(Math.round(v * 1e10) / 1e10);
      return formatValue(p, v, ctx);
    }
    default: return formatValue(p, v, ctx);
  }
}

export function exportCsv(c: Collection, rows: DbRecord[], res: Resolver, props = c.properties): string {
  return toCsv(props.map((p) => p.name), rows.map((r) => props.map((p) => csvValue(p, res.value(r, p), res.ctx))));
}

/** Builds properties and values from parsed CSV rows. The first column becomes the title. */
export function planCsvImport(table: string[][], existing?: Collection): { properties: PropertyDef[]; rows: RecordValues[]; created: PropertyDef[] } {
  const [header = [], ...body] = table;
  const props: PropertyDef[] = existing ? existing.properties.map((p) => ({ ...p, options: p.options ? [...p.options] : undefined })) : [];
  const created: PropertyDef[] = [];
  const cols: Array<PropertyDef | null> = header.map((rawName, i) => {
    const name = rawName.trim() || `Column ${i + 1}`;
    const match = props.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (match) return PROPERTY_TYPES[match.type].computed ? null : match;
    if (!existing && i === 0) {
      const t = newProperty("title", name);
      props.push(t);
      created.push(t);
      return t;
    }
    const type = inferType(body.slice(0, 500).map((r) => r[i] ?? ""));
    const p = newProperty(type, name, type === "currency" ? { currency: "USD" } : {});
    props.push(p);
    created.push(p);
    return p;
  });
  if (!props.some((p) => p.type === "title")) props.unshift(newProperty("title", "Name"));
  const rows = body.map((line) => {
    const values: RecordValues = {};
    cols.forEach((p, i) => {
      if (!p) return;
      const parsed = parseInput(p, line[i] ?? "");
      if (!parsed) return;
      if (parsed.options) p.options = parsed.options;
      if (parsed.value !== null && parsed.value !== "" && !(Array.isArray(parsed.value) && !parsed.value.length)) values[p.id] = parsed.value;
    });
    return values;
  });
  return { properties: props, rows, created };
}

// Re-exported for views.
export { compareF, toStr, isEmptyValue };
