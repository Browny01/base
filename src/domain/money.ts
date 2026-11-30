/**
 * Exact money arithmetic. Amounts are integers in minor units (cents); sums of
 * integers are exact. Currency conversion multiplies by a decimal-string rate
 * with BigInt and rounds half away from zero once, at the end.
 */

const digitsCache = new Map<string, number>();

/** Minor-unit digits for an ISO 4217 code (USD 2, JPY 0, KWD 3). */
export function minorDigits(currency: string): number {
  let d = digitsCache.get(currency);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      d = 2;
    }
    digitsCache.set(currency, d);
  }
  return d;
}

export const isCurrencyCode = (c: string) => {
  if (!/^[A-Z]{3}$/.test(c)) return false;
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: c });
    return true;
  } catch {
    return false;
  }
};

export const COMMON_CURRENCIES = ["USD", "EUR", "GBP", "AUD", "CAD", "NZD", "JPY", "CHF", "SGD", "INR", "CNY", "SEK", "NOK", "DKK", "HKD", "ZAR", "BRL", "MXN"];

/**
 * Parses user input ("1,234.50", "-12", "(8.00)", "$9.99", "1.234,50" with a
 * comma decimal) into minor units. Returns null for anything that isn't a
 * number. Never goes through floating point.
 */
export function parseMoney(input: string, currency: string): number | null {
  let s = input.trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) (neg = true), (s = s.slice(1, -1));
  s = s.replace(/[\s '’]/g, "").replace(/[^\d.,+-]/g, "");
  if (s.startsWith("-")) (neg = !neg), (s = s.slice(1));
  else if (s.startsWith("+")) s = s.slice(1);
  if (s.endsWith("-")) (neg = !neg), (s = s.slice(0, -1));
  if (!s || /[+-]/.test(s)) return null;
  // Decimal separator. Both present: the last one. One kind: "." is a decimal unless repeated;
  // "," is a decimal unless repeated or followed by exactly three digits ("1,234").
  let intPart = s;
  let frac = "";
  const dots = s.split(".").length - 1;
  const commas = s.split(",").length - 1;
  let sep = -1;
  if (dots && commas) sep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  else if (dots === 1) sep = s.indexOf(".");
  else if (commas === 1 && s.length - s.indexOf(",") - 1 !== 3) sep = s.indexOf(",");
  if (sep >= 0) {
    intPart = s.slice(0, sep);
    frac = s.slice(sep + 1);
  }
  intPart = intPart.replace(/[.,]/g, "");
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac) || (!intPart && !frac)) return null;
  const d = minorDigits(currency);
  // Round half away from zero on extra fraction digits.
  let units = BigInt((intPart || "0") + frac.slice(0, d).padEnd(d, "0"));
  if (frac.length > d && Number(frac[d]) >= 5) units += 1n;
  const n = Number(units);
  if (!Number.isSafeInteger(n)) return null;
  return neg ? -n : n;
}

/** Minor units → decimal string with a dot ("1234.50"), for inputs and CSV. */
export function toDecimalString(minor: number, currency: string): string {
  const d = minorDigits(currency);
  const neg = minor < 0;
  const abs = String(Math.abs(Math.trunc(minor))).padStart(d + 1, "0");
  const s = d ? `${abs.slice(0, -d)}.${abs.slice(-d)}` : abs;
  return neg ? `-${s}` : s;
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function fmt(currency: string, compact: boolean) {
  const key = `${currency}|${compact}`;
  let f = fmtCache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, compact ? { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 } : { style: "currency", currency });
    } catch {
      f = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    fmtCache.set(key, f);
  }
  return f;
}

/** Display string. Uses the decimal string, so large amounts never lose cents to floating point. */
export function formatMoney(minor: number, currency: string, opts: { compact?: boolean; sign?: boolean } = {}): string {
  const d = minorDigits(currency);
  const f = fmt(currency, !!opts.compact);
  // Intl accepts decimal strings exactly (ES2023); fall back to a number for older engines.
  const dec = toDecimalString(minor, currency);
  let out: string;
  try {
    out = (f.format as (v: string | number) => string)(opts.compact ? Number(dec) : (dec as unknown as number));
  } catch {
    out = f.format(minor / 10 ** d);
  }
  return opts.sign && minor > 0 ? `+${out}` : out;
}

/** "1.0842" → [108420000n, 8]. Null for anything that isn't a positive decimal. */
function parseRate(rate: string): bigint | null {
  const m = /^\s*(\d+)(?:\.(\d{0,12}))?\s*$/.exec(rate);
  if (!m) return null;
  const v = BigInt(m[1]! + (m[2] ?? "").padEnd(12, "0"));
  return v > 0n ? v : null;
}

export interface FxSettings {
  baseCurrency: string;
  /** 1 unit of the code = rate units of the base currency. */
  rates: Record<string, string>;
}

/**
 * Converts minor units of `from` into minor units of `to` through the base
 * currency. Returns null when a rate is missing. One rounding step, half away
 * from zero.
 */
export function convert(minor: number, from: string, to: string, fx: FxSettings): number | null {
  if (from === to || minor === 0) return minor;
  const SCALE = 10n ** 12n;
  const rateFrom = from === fx.baseCurrency ? SCALE : fx.rates[from] ? parseRate(fx.rates[from]!) : null;
  const rateTo = to === fx.baseCurrency ? SCALE : fx.rates[to] ? parseRate(fx.rates[to]!) : null;
  if (!rateFrom || !rateTo) return null;
  const dFrom = BigInt(minorDigits(from));
  const dTo = BigInt(minorDigits(to));
  // value_to_minor = minor * rateFrom / rateTo * 10^(dTo - dFrom)
  let num = BigInt(minor) * rateFrom;
  let den = rateTo;
  if (dTo >= dFrom) num *= 10n ** (dTo - dFrom);
  else den *= 10n ** (dFrom - dTo);
  const neg = num < 0n;
  const a = neg ? -num : num;
  let q = a / den;
  if ((a % den) * 2n >= den) q += 1n;
  const n = Number(neg ? -q : q);
  return Number.isSafeInteger(n) ? n : null;
}

/** Sums amounts in mixed currencies into `to`. Amounts without a rate are counted in `missing`. */
export function sumIn(items: Iterable<{ amount: number; currency: string }>, to: string, fx: FxSettings): { total: number; missing: Set<string> } {
  let total = 0;
  const missing = new Set<string>();
  for (const it of items) {
    const v = convert(it.amount, it.currency, to, fx);
    if (v === null) missing.add(it.currency);
    else total += v;
  }
  return { total, missing };
}
