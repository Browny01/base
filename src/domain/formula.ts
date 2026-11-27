/**
 * Formula engine for database properties.
 *
 * A small, restricted expression language: literals, `prop("Name")`, arithmetic,
 * comparison, `&&` `||` `!`, and a fixed set of functions. It is parsed into an
 * AST and interpreted; nothing is ever passed to `eval`/`Function`, there is no
 * property access, assignment or looping, and evaluation has a step budget, so
 * a formula can't reach outside its record or hang the app.
 *
 * Values: number · string · boolean · Date · null · arrays of those.
 */

export type FValue = number | string | boolean | Date | null | FValue[];

export type Ast =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "null" }
  | { t: "prop"; name: string }
  | { t: "call"; fn: string; args: Ast[] }
  | { t: "un"; op: "-" | "!"; a: Ast }
  | { t: "bin"; op: string; a: Ast; b: Ast };

export class FormulaError extends Error {}

type Tok = { k: "num" | "str" | "id" | "op" | "eof"; v: string; at: number };

const OPS = ["==", "!=", "<=", ">=", "&&", "||", "+", "-", "*", "/", "%", "^", "<", ">", "!", "(", ")", ","];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
      if (!m) throw new FormulaError(`Unexpected "${c}"`);
      out.push({ k: "num", v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < src.length) {
          const n = src[j + 1]!;
          s += n === "n" ? "\n" : n === "t" ? "\t" : n;
          j += 2;
        } else s += src[j++];
      }
      if (j >= src.length) throw new FormulaError("Unclosed quote");
      out.push({ k: "str", v: s, at: i });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ k: "id", v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new FormulaError(`Unexpected "${c}"`);
    out.push({ k: "op", v: op, at: i });
    i += op.length;
  }
  out.push({ k: "eof", v: "", at: src.length });
  return out;
}

/** Binary operators by precedence, lowest first. */
const LEVELS: string[][] = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

export function parseFormula(src: string): Ast {
  if (src.length > 4000) throw new FormulaError("Formula is too long");
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p]!;
  const eat = (v?: string) => {
    const t = toks[p]!;
    if (v !== undefined && t.v !== v) throw new FormulaError(t.k === "eof" ? `Expected "${v}"` : `Expected "${v}" but found "${t.v}"`);
    p++;
    return t;
  };
  let depth = 0;
  const level = (n: number): Ast => {
    if (n === LEVELS.length) return unary();
    let a = level(n + 1);
    while (peek().k === "op" && LEVELS[n]!.includes(peek().v)) {
      const op = eat().v;
      a = { t: "bin", op, a, b: level(n + 1) };
    }
    return a;
  };
  const unary = (): Ast => {
    const t = peek();
    if (t.k === "op" && (t.v === "-" || t.v === "!")) {
      eat();
      return { t: "un", op: t.v as "-" | "!", a: unary() };
    }
    return power();
  };
  const power = (): Ast => {
    const a = primary();
    if (peek().v === "^") {
      eat();
      return { t: "bin", op: "^", a, b: unary() };
    }
    return a;
  };
  const primary = (): Ast => {
    if (++depth > 200) throw new FormulaError("Formula is nested too deeply");
    try {
      const t = eat();
      if (t.k === "num") return { t: "num", v: Number(t.v) };
      if (t.k === "str") return { t: "str", v: t.v };
      if (t.k === "op" && t.v === "(") {
        const e = level(0);
        eat(")");
        return e;
      }
      if (t.k === "id") {
        if (t.v === "true" || t.v === "false") return { t: "bool", v: t.v === "true" };
        if (t.v === "null") return { t: "null" };
        if (t.v === "pi") return { t: "num", v: Math.PI };
        if (peek().v !== "(") throw new FormulaError(`Unknown name "${t.v}". Use prop("${t.v}") for a property.`);
        eat("(");
        const args: Ast[] = [];
        if (peek().v !== ")") {
          args.push(level(0));
          while (peek().v === ",") {
            eat();
            args.push(level(0));
          }
        }
        eat(")");
        const fn = t.v;
        if (fn === "prop") {
          if (args.length !== 1 || args[0]!.t !== "str") throw new FormulaError('prop() takes a property name in quotes, like prop("Price")');
          return { t: "prop", name: (args[0] as { v: string }).v };
        }
        const def = FUNCTIONS[fn];
        if (!def) throw new FormulaError(`Unknown function "${fn}"`);
        if (args.length < def.min || args.length > def.max) throw new FormulaError(`${fn}() takes ${def.min === def.max ? def.min : `${def.min}–${def.max === Infinity ? "any" : def.max}`} argument${def.max === 1 ? "" : "s"}`);
        return { t: "call", fn, args };
      }
      throw new FormulaError(t.k === "eof" ? "Formula ends unexpectedly" : `Unexpected "${t.v}"`);
    } finally {
      depth--;
    }
  };
  const ast = level(0);
  if (peek().k !== "eof") throw new FormulaError(`Unexpected "${peek().v}"`);
  return ast;
}

/** Property names a formula reads. */
export function formulaRefs(ast: Ast, out = new Set<string>()): Set<string> {
  if (ast.t === "prop") out.add(ast.name);
  else if (ast.t === "call") ast.args.forEach((a) => formulaRefs(a, out));
  else if (ast.t === "un") formulaRefs(ast.a, out);
  else if (ast.t === "bin") (formulaRefs(ast.a, out), formulaRefs(ast.b, out));
  return out;
}

// ---- Evaluation ----------------------------------------------------------

export interface FormulaEnv {
  prop: (name: string) => FValue;
  now: () => Date;
}

const STEP_LIMIT = 20_000;

export const isEmptyValue = (v: FValue | undefined): boolean =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "number" && Number.isNaN(v));

export function toNum(v: FValue): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "string") {
    const n = Number(v.replace(/[, _]/g, ""));
    return v.trim() === "" ? 0 : n;
  }
  if (Array.isArray(v)) return v.length;
  return 0;
}

export function toStr(v: FValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return Number.isFinite(v) ? String(Math.round(v * 1e10) / 1e10) : Number.isNaN(v) ? "" : String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return fmtDate(v, (v.getHours() || v.getMinutes()) ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD");
  return v.map(toStr).join(", ");
}

const truthy = (v: FValue) => (Array.isArray(v) ? v.length > 0 : v instanceof Date ? true : !!v);

function toDate(v: FValue): Date | null {
  if (v instanceof Date) return v;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const [d, t] = v.split(/[T ]/);
    const [y, m, dd] = d!.split("-").map(Number);
    const [hh, mm] = (t ?? "0:0").split(":").map(Number);
    return new Date(y!, m! - 1, dd!, hh || 0, mm || 0);
  }
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v);
  return null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function fmtDate(d: Date, pattern = "YYYY-MM-DD"): string {
  return pattern.replace(/YYYY|MMM|MM|DD|ddd|HH|mm/g, (k) =>
    k === "YYYY" ? String(d.getFullYear()) : k === "MMM" ? MONTHS[d.getMonth()]! : k === "MM" ? pad(d.getMonth() + 1)
      : k === "DD" ? pad(d.getDate()) : k === "ddd" ? DAYS[d.getDay()]! : k === "HH" ? pad(d.getHours()) : pad(d.getMinutes()),
  );
}

const UNIT_MS: Record<string, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000, weeks: 604_800_000 };
const unitOf = (u: FValue) => {
  const s = toStr(u).toLowerCase().replace(/s?$/, "s");
  if (!["minutes", "hours", "days", "weeks", "months", "years"].includes(s)) throw new FormulaError(`Unknown unit "${toStr(u)}" (use days, weeks, months, years, hours or minutes)`);
  return s;
};

function addTo(d: Date, n: number, unit: string): Date {
  const out = new Date(d);
  if (unit === "months") out.setMonth(out.getMonth() + n);
  else if (unit === "years") out.setFullYear(out.getFullYear() + n);
  else if (unit === "days") out.setDate(out.getDate() + n);
  else if (unit === "weeks") out.setDate(out.getDate() + n * 7);
  else out.setTime(out.getTime() + n * UNIT_MS[unit]!);
  return out;
}

function between(a: Date, b: Date, unit: string): number {
  if (unit === "months" || unit === "years") {
    let m = (a.getFullYear() - b.getFullYear()) * 12 + (a.getMonth() - b.getMonth());
    if (m > 0 && a.getDate() < b.getDate()) m--;
    if (m < 0 && a.getDate() > b.getDate()) m++;
    return unit === "years" ? Math.trunc(m / 12) : m;
  }
  if (unit === "days" || unit === "weeks") {
    // Calendar days, so DST doesn't shift the count.
    const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    const days = Math.round((da - db) / 86_400_000);
    return unit === "weeks" ? Math.trunc(days / 7) : days;
  }
  return Math.trunc((a.getTime() - b.getTime()) / UNIT_MS[unit]!);
}

const list = (v: FValue): FValue[] => (Array.isArray(v) ? v : isEmptyValue(v) ? [] : [v]);
const nums = (args: FValue[]) => args.flatMap(list).filter((x) => !isEmptyValue(x)).map(toNum);

interface FnDef {
  min: number;
  max: number;
  /** Lazy functions receive thunks so untaken branches aren't evaluated. */
  lazy?: boolean;
  doc: string;
  run: (args: FValue[], env: FormulaEnv) => FValue;
  runLazy?: (args: Array<() => FValue>, env: FormulaEnv) => FValue;
}

const fn = (min: number, max: number, doc: string, run: FnDef["run"]): FnDef => ({ min, max, doc, run });

export const FUNCTIONS: Record<string, FnDef> = {
  if: { min: 3, max: 3, lazy: true, doc: "if(condition, then, else)", run: () => null, runLazy: ([c, a, b]) => (truthy(c!()) ? a!() : b!()) },
  ifs: {
    min: 3, max: 41, lazy: true, doc: "ifs(cond1, value1, cond2, value2, …, else)", run: () => null,
    runLazy: (args) => {
      for (let i = 0; i + 1 < args.length; i += 2) if (truthy(args[i]!())) return args[i + 1]!();
      return args.length % 2 ? args[args.length - 1]!() : null;
    },
  },
  and: { min: 1, max: Infinity, lazy: true, doc: "and(a, b, …)", run: () => null, runLazy: (args) => args.every((a) => truthy(a())) },
  or: { min: 1, max: Infinity, lazy: true, doc: "or(a, b, …)", run: () => null, runLazy: (args) => args.some((a) => truthy(a())) },
  not: fn(1, 1, "not(value)", ([a]) => !truthy(a!)),
  empty: fn(1, 1, "empty(value): true when blank", ([a]) => isEmptyValue(a!)),
  coalesce: fn(1, Infinity, "coalesce(a, b, …): first non-empty value", (args) => args.find((a) => !isEmptyValue(a)) ?? null),

  length: fn(1, 1, "length(text or list)", ([a]) => (Array.isArray(a) ? a.length : toStr(a!).length)),
  concat: fn(1, Infinity, "concat(a, b, …)", (args) => args.map(toStr).join("")),
  join: fn(1, 2, 'join(list, ", ")', ([a, sep]) => list(a!).map(toStr).join(sep === undefined ? ", " : toStr(sep))),
  contains: fn(2, 2, "contains(text or list, value)", ([a, b]) =>
    Array.isArray(a) ? a.some((x) => toStr(x).toLowerCase() === toStr(b!).toLowerCase()) : toStr(a!).toLowerCase().includes(toStr(b!).toLowerCase())),
  lower: fn(1, 1, "lower(text)", ([a]) => toStr(a!).toLowerCase()),
  upper: fn(1, 1, "upper(text)", ([a]) => toStr(a!).toUpperCase()),
  trim: fn(1, 1, "trim(text)", ([a]) => toStr(a!).trim()),
  replace: fn(3, 3, "replace(text, find, with): every occurrence, literal match", ([a, b, c]) => toStr(a!).split(toStr(b!)).join(toStr(c!))),
  slice: fn(2, 3, "slice(text, start, end)", ([a, s, e]) => toStr(a!).slice(toNum(s!), e === undefined ? undefined : toNum(e))),
  startsWith: fn(2, 2, "startsWith(text, prefix)", ([a, b]) => toStr(a!).startsWith(toStr(b!))),
  format: fn(1, 1, "format(value): as text", ([a]) => toStr(a!)),
  toNumber: fn(1, 1, "toNumber(text)", ([a]) => {
    const n = toNum(a!);
    return Number.isNaN(n) ? null : n;
  }),
  repeat: fn(2, 2, "repeat(text, times)", ([a, n]) => toStr(a!).repeat(Math.max(0, Math.min(200, Math.floor(toNum(n!)))))),

  round: fn(1, 2, "round(number, digits)", ([a, d]) => {
    const f = 10 ** (d === undefined ? 0 : Math.max(0, Math.min(10, toNum(d))));
    return Math.round(toNum(a!) * f) / f;
  }),
  floor: fn(1, 1, "floor(number)", ([a]) => Math.floor(toNum(a!))),
  ceil: fn(1, 1, "ceil(number)", ([a]) => Math.ceil(toNum(a!))),
  abs: fn(1, 1, "abs(number)", ([a]) => Math.abs(toNum(a!))),
  sqrt: fn(1, 1, "sqrt(number)", ([a]) => Math.sqrt(toNum(a!))),
  pow: fn(2, 2, "pow(base, exponent)", ([a, b]) => toNum(a!) ** toNum(b!)),
  min: fn(1, Infinity, "min(a, b, … or a list)", (args) => (nums(args).length ? Math.min(...nums(args)) : null)),
  max: fn(1, Infinity, "max(a, b, … or a list)", (args) => (nums(args).length ? Math.max(...nums(args)) : null)),
  sum: fn(1, Infinity, "sum(a, b, … or a list)", (args) => nums(args).reduce((s, n) => s + n, 0)),
  mean: fn(1, Infinity, "mean(a, b, … or a list)", (args) => {
    const n = nums(args);
    return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null;
  }),
  clamp: fn(3, 3, "clamp(number, min, max)", ([a, lo, hi]) => Math.min(toNum(hi!), Math.max(toNum(lo!), toNum(a!)))),

  now: fn(0, 0, "now()", (_, env) => env.now()),
  today: fn(0, 0, "today()", (_, env) => {
    const d = env.now();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }),
  date: fn(1, 1, 'date("2026-05-01")', ([a]) => toDate(a!)),
  dateAdd: fn(3, 3, 'dateAdd(date, amount, "days")', ([d, n, u]) => {
    const dd = toDate(d!);
    return dd ? addTo(dd, toNum(n!), unitOf(u!)) : null;
  }),
  dateSubtract: fn(3, 3, 'dateSubtract(date, amount, "days")', ([d, n, u]) => {
    const dd = toDate(d!);
    return dd ? addTo(dd, -toNum(n!), unitOf(u!)) : null;
  }),
  dateBetween: fn(3, 3, 'dateBetween(end, start, "days")', ([a, b, u]) => {
    const da = toDate(a!);
    const db = toDate(b!);
    return da && db ? between(da, db, unitOf(u!)) : null;
  }),
  formatDate: fn(1, 2, 'formatDate(date, "MMM DD, YYYY")', ([d, p]) => {
    const dd = toDate(d!);
    return dd ? fmtDate(dd, p === undefined ? "YYYY-MM-DD" : toStr(p)) : "";
  }),
  year: fn(1, 1, "year(date)", ([d]) => toDate(d!)?.getFullYear() ?? null),
  month: fn(1, 1, "month(date): 1–12", ([d]) => (toDate(d!) ? toDate(d!)!.getMonth() + 1 : null)),
  day: fn(1, 1, "day(date): day of month", ([d]) => toDate(d!)?.getDate() ?? null),
  weekday: fn(1, 1, "weekday(date): 0 Sunday – 6 Saturday", ([d]) => toDate(d!)?.getDay() ?? null),
  start: fn(1, 1, "start(date range)", ([d]) => (Array.isArray(d) ? d[0] ?? null : d!)),
  end: fn(1, 1, "end(date range)", ([d]) => (Array.isArray(d) ? d[d.length - 1] ?? null : d!)),

  at: fn(2, 2, "at(list, index)", ([a, i]) => list(a!).at(toNum(i!)) ?? null),
  first: fn(1, 1, "first(list)", ([a]) => list(a!)[0] ?? null),
  last: fn(1, 1, "last(list)", ([a]) => list(a!).at(-1) ?? null),
  count: fn(1, 1, "count(list): non-empty items", ([a]) => list(a!).filter((x) => !isEmptyValue(x)).length),
  unique: fn(1, 1, "unique(list)", ([a]) => [...new Map(list(a!).map((x) => [toStr(x), x])).values()]),
  sort: fn(1, 1, "sort(list)", ([a]) => [...list(a!)].sort(compareF)),
  reverse: fn(1, 1, "reverse(list)", ([a]) => [...list(a!)].reverse()),
};

export function compareF(a: FValue, b: FValue): number {
  if (a instanceof Date || b instanceof Date) return toNum(a) - toNum(b);
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return toStr(a).localeCompare(toStr(b), undefined, { numeric: true });
}

function equalF(a: FValue, b: FValue): boolean {
  if (a instanceof Date || b instanceof Date) return toNum(a) === toNum(b);
  if (Array.isArray(a) || Array.isArray(b)) return toStr(a) === toStr(b);
  if (typeof a === "number" || typeof b === "number") {
    if (isEmptyValue(a) || isEmptyValue(b)) return isEmptyValue(a) && isEmptyValue(b);
    return toNum(a) === toNum(b);
  }
  if (a === null || b === null) return isEmptyValue(a) && isEmptyValue(b);
  return a === b;
}

export function evaluate(ast: Ast, env: FormulaEnv): FValue {
  let steps = 0;
  const ev = (n: Ast): FValue => {
    if (++steps > STEP_LIMIT) throw new FormulaError("Formula took too many steps");
    switch (n.t) {
      case "num": return n.v;
      case "str": return n.v;
      case "bool": return n.v;
      case "null": return null;
      case "prop": return env.prop(n.name);
      case "un": return n.op === "-" ? -toNum(ev(n.a)) : !truthy(ev(n.a));
      case "call": {
        const def = FUNCTIONS[n.fn]!;
        if (def.lazy) return def.runLazy!(n.args.map((a) => () => ev(a)), env);
        return def.run(n.args.map(ev), env);
      }
      case "bin": {
        if (n.op === "&&") return truthy(ev(n.a)) && truthy(ev(n.b));
        if (n.op === "||") return truthy(ev(n.a)) || truthy(ev(n.b));
        const a = ev(n.a);
        const b = ev(n.b);
        switch (n.op) {
          case "+":
            if (a instanceof Date && typeof b === "number") return new Date(a.getTime() + b * 86_400_000);
            if (typeof a === "string" || typeof b === "string" || Array.isArray(a) || Array.isArray(b)) return toStr(a) + toStr(b);
            return toNum(a) + toNum(b);
          case "-":
            if (a instanceof Date && b instanceof Date) return between(a, b, "days");
            if (a instanceof Date && typeof b === "number") return new Date(a.getTime() - b * 86_400_000);
            return toNum(a) - toNum(b);
          case "*": return toNum(a) * toNum(b);
          case "/": {
            const d = toNum(b);
            return d === 0 ? null : toNum(a) / d;
          }
          case "%": {
            const d = toNum(b);
            return d === 0 ? null : toNum(a) % d;
          }
          case "^": return toNum(a) ** toNum(b);
          case "==": return equalF(a, b);
          case "!=": return !equalF(a, b);
          case "<": return compareF(a, b) < 0;
          case "<=": return compareF(a, b) <= 0;
          case ">": return compareF(a, b) > 0;
          case ">=": return compareF(a, b) >= 0;
        }
        throw new FormulaError(`Unknown operator ${n.op}`);
      }
    }
  };
  return ev(ast);
}

/** Parse cache: formulas are re-evaluated per record, parsed once per source. */
const parsed = new Map<string, Ast | FormulaError>();
export function compile(src: string): Ast | FormulaError {
  let hit = parsed.get(src);
  if (!hit) {
    try {
      hit = parseFormula(src);
    } catch (e) {
      hit = e instanceof FormulaError ? e : new FormulaError(String(e));
    }
    if (parsed.size > 500) parsed.clear();
    parsed.set(src, hit);
  }
  return hit;
}
