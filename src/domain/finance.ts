import { addDays, parseLocalDate, toLocalDate } from "./dates";
import { parseDate } from "./database";
import { convert, parseMoney, type FxSettings } from "./money";
import { nextOccurrence } from "./recurrence";
import type { Account, AccountType, Budget, Id, LocalDate, Recurrence, RecurringItem, SavingsGoal, Transaction } from "./types";

export const ACCOUNT_TYPES: Array<{ id: AccountType; label: string; liability?: boolean; valued?: boolean }> = [
  { id: "checking", label: "Everyday" },
  { id: "savings", label: "Savings" },
  { id: "cash", label: "Cash" },
  { id: "credit", label: "Credit card", liability: true },
  { id: "investment", label: "Investment", valued: true },
  { id: "property", label: "Property / asset", valued: true },
  { id: "loan", label: "Loan / mortgage", liability: true },
  { id: "other", label: "Other" },
];
export const accountTypeLabel = (t: AccountType) => ACCOUNT_TYPES.find((a) => a.id === t)?.label ?? t;
export const isLiability = (t: AccountType) => !!ACCOUNT_TYPES.find((a) => a.id === t)?.liability;

export const EXPENSE_CATEGORIES = [
  "Housing", "Utilities", "Groceries", "Dining", "Transport", "Travel", "Health", "Insurance", "Shopping", "Entertainment",
  "Subscriptions", "Education", "Gifts", "Fees", "Taxes", "Software", "Equipment", "Marketing", "Contractors", "Other",
];
export const INCOME_CATEGORIES = ["Salary", "Business income", "Freelance", "Interest", "Dividends", "Refunds", "Gifts received", "Other income"];
export const TRANSFER = "Transfer";

export const isTransfer = (t: Pick<Transaction, "transferId" | "category">) => !!t.transferId || t.category === TRANSFER;

export const monthOf = (d: LocalDate) => d.slice(0, 7);
export const monthStart = (d: LocalDate) => `${d.slice(0, 7)}-01`;
export function addMonthsTo(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const monthLabel = (month: string, style: "short" | "long" = "short") =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: style, year: style === "long" ? "numeric" : "2-digit" });

/**
 * Balance per account on a date (inclusive), in the account's own currency.
 * Valued accounts (investments, property) use their latest valuation on or
 * before the date, plus transactions after it.
 */
export function accountBalance(a: Account, txns: Transaction[], on: LocalDate | null = null): number {
  let base = a.opening;
  let after: LocalDate | null = null;
  for (const v of a.valuations) {
    if (on && v.date > on) continue;
    if (!after || v.date >= after) (after = v.date), (base = v.value);
  }
  let sum = base;
  for (const t of txns) {
    if (t.deletedAt) continue;
    if (on && t.date > on) continue;
    if (after && t.date <= after) continue;
    sum += t.amount;
  }
  return sum;
}

export interface FinanceIndex {
  byAccount: Map<Id, Transaction[]>;
  /** Live, sorted newest first. */
  all: Transaction[];
  categories: string[];
}

export function buildFinanceIndex(txns: Iterable<Transaction>): FinanceIndex {
  const byAccount = new Map<Id, Transaction[]>();
  const all: Transaction[] = [];
  const cats = new Set<string>();
  for (const t of txns) {
    if (t.deletedAt) continue;
    all.push(t);
    if (t.category) cats.add(t.category);
    if (t.accountId) (byAccount.get(t.accountId) ?? byAccount.set(t.accountId, []).get(t.accountId)!).push(t);
  }
  all.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
  return { byAccount, all, categories: [...cats].sort((a, b) => a.localeCompare(b)) };
}

export interface MonthFlow {
  month: string;
  income: number;
  expense: number;
}

/** Income and spending per month in the base currency (transfers excluded). */
export function cashFlow(txns: Transaction[], months: string[], fx: FxSettings, filter?: (t: Transaction) => boolean): { flows: MonthFlow[]; missing: Set<string> } {
  const idx = new Map(months.map((m, i) => [m, i]));
  const flows = months.map((month) => ({ month, income: 0, expense: 0 }));
  const missing = new Set<string>();
  for (const t of txns) {
    if (t.deletedAt || isTransfer(t) || (filter && !filter(t))) continue;
    const i = idx.get(monthOf(t.date));
    if (i === undefined) continue;
    const v = convert(t.amount, t.currency, fx.baseCurrency, fx);
    if (v === null) {
      missing.add(t.currency);
      continue;
    }
    if (v >= 0) flows[i]!.income += v;
    else flows[i]!.expense += -v;
  }
  return { flows, missing };
}

/** Net spending per category in [from, to] (refunds reduce it). Largest first. */
export function spendingByCategory(txns: Transaction[], from: LocalDate, to: LocalDate, fx: FxSettings, filter?: (t: Transaction) => boolean) {
  const map = new Map<string, number>();
  const spent = new Set<string>();
  const missing = new Set<string>();
  for (const t of txns) {
    if (t.deletedAt || isTransfer(t) || t.date < from || t.date > to || (filter && !filter(t))) continue;
    const v = convert(t.amount, t.currency, fx.baseCurrency, fx);
    if (v === null) {
      missing.add(t.currency);
      continue;
    }
    const k = t.category || "Uncategorised";
    if (v < 0) spent.add(k);
    map.set(k, (map.get(k) ?? 0) - v);
  }
  // Income-only categories aren't spending; refunds net against the category they belong to.
  const rows = [...map.entries()].filter(([k, v]) => spent.has(k) && v > 0).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
  return { rows, missing };
}

export interface BudgetStatus {
  budget: Budget;
  spent: number;
  remaining: number;
  ratio: number;
}

/** Spending against each monthly budget for a month, in the budget's currency. */
export function budgetStatus(budgets: Budget[], txns: Transaction[], month: string, fx: FxSettings): BudgetStatus[] {
  const spentBy = new Map<string, Array<{ amount: number; currency: string }>>();
  for (const t of txns) {
    if (t.deletedAt || isTransfer(t) || monthOf(t.date) !== month) continue;
    const k = t.category || "Uncategorised";
    (spentBy.get(k) ?? spentBy.set(k, []).get(k)!).push(t);
  }
  return budgets.filter((b) => !b.deletedAt).map((b) => {
    let spent = 0;
    for (const t of spentBy.get(b.category) ?? []) spent -= convert(t.amount, t.currency, b.currency, fx) ?? 0;
    spent = Math.max(0, spent);
    return { budget: b, spent, remaining: b.amount - spent, ratio: b.amount > 0 ? spent / b.amount : 0 };
  });
}

/** Net worth (assets − liabilities, base currency) at the end of each month. */
export function netWorthHistory(accounts: Account[], index: FinanceIndex, months: string[], fx: FxSettings) {
  const live = accounts.filter((a) => !a.deletedAt);
  // An account counts from when it started: its creation, first transaction or first valuation, whichever is earliest.
  const startOf = new Map(live.map((a) => {
    let s = toLocalDate(new Date(a.createdAt));
    for (const t of index.byAccount.get(a.id) ?? []) if (t.date < s) s = t.date;
    for (const v of a.valuations) if (v.date < s) s = v.date;
    return [a.id, s];
  }));
  const missing = new Set<string>();
  const points = months.map((month) => {
    const end = addDays(`${addMonthsTo(month, 1)}-01`, -1);
    let assets = 0;
    let liabilities = 0;
    for (const a of live) {
      if (startOf.get(a.id)! > end) continue;
      const bal = accountBalance(a, index.byAccount.get(a.id) ?? [], end);
      const v = convert(bal, a.currency, fx.baseCurrency, fx);
      if (v === null) {
        missing.add(a.currency);
        continue;
      }
      // Liabilities carry negative balances; positive balances on any account are assets.
      if (v < 0) liabilities += -v;
      else assets += v;
    }
    return { month, assets, liabilities, net: assets - liabilities };
  });
  return { points, missing };
}

/** Recurring items normalised to a monthly amount (yearly ÷ 12, weekly × 52 ÷ 12). Exact to the minor unit, rounded once. */
export function monthlyAmount(r: Pick<RecurringItem, "amount" | "recurrence">): number {
  const n = Math.max(1, r.recurrence.interval || 1);
  const per = { daily: 365, weekly: 52, monthly: 12, yearly: 1 }[r.recurrence.freq] / n;
  const weekdays = r.recurrence.freq === "weekly" && r.recurrence.byWeekday?.length ? r.recurrence.byWeekday.length : 1;
  return Math.round((r.amount * per * weekdays) / 12);
}

/** Every due date from `nextDate` up to and including `upTo`. */
export function dueDates(r: Pick<RecurringItem, "recurrence" | "nextDate">, upTo: LocalDate, limit = 400): LocalDate[] {
  const out: LocalDate[] = [];
  let d = r.nextDate;
  const until = r.recurrence.until ?? null;
  while (d <= upTo && out.length < limit) {
    if (until && d > until) break;
    out.push(d);
    d = nextOccurrence(r.recurrence, r.nextDate, d);
  }
  return out;
}

export const nextDue = (rec: Recurrence, anchor: LocalDate, after: LocalDate) => nextOccurrence(rec, anchor, after);

export function savingsProgress(g: SavingsGoal, accounts: Map<Id, Account>, index: FinanceIndex, fx: FxSettings): { saved: number; ratio: number } {
  let saved = g.saved;
  const a = g.accountId ? accounts.get(g.accountId) : undefined;
  if (a && !a.deletedAt) saved = convert(accountBalance(a, index.byAccount.get(a.id) ?? []), a.currency, g.currency, fx) ?? g.saved;
  return { saved, ratio: g.target > 0 ? Math.max(0, Math.min(1, saved / g.target)) : 0 };
}

export const lastMonths = (todayDate: LocalDate, n: number) => Array.from({ length: n }, (_, i) => addMonthsTo(monthOf(todayDate), i - n + 1));

// ---------------------------------------------------------------------------
// CSV import

export interface TxnColumns {
  date: number;
  amount: number | null;
  /** Bank exports with separate debit / credit columns. */
  debit: number | null;
  credit: number | null;
  payee: number | null;
  category: number | null;
  notes: number | null;
}

const find = (header: string[], re: RegExp) => {
  const i = header.findIndex((h) => re.test(h.trim()));
  return i >= 0 ? i : null;
};

/** Guesses which column holds what from the header row. */
export function guessColumns(header: string[]): TxnColumns {
  const date = find(header, /^(transaction |posted |posting |value )?date$|^date/i) ?? 0;
  const debit = find(header, /debit|withdrawal|money out|paid out|spent/i);
  const credit = find(header, /credit|deposit|money in|paid in|received/i);
  const amount = find(header, /^amount|^value$|^sum$|amount$/i);
  return {
    date,
    amount: amount ?? (debit === null && credit === null ? 1 : null),
    debit: amount === null ? debit : null,
    credit: amount === null ? credit : null,
    payee: find(header, /payee|merchant|description|narrative|details|name|memo/i),
    category: find(header, /categor/i),
    notes: find(header, /note|reference|memo/i),
  };
}

export interface PlannedTxn {
  date: LocalDate;
  amount: number;
  payee: string;
  category: string;
  notes: string;
  importKey: string;
}

/** Turns CSV rows into transactions. Rows without a parseable date or amount are reported, not guessed. */
export function planTxnImport(rows: string[][], cols: TxnColumns, currency: string, opts: { invert?: boolean } = {}): { txns: PlannedTxn[]; skipped: number[] } {
  const txns: PlannedTxn[] = [];
  const skipped: number[] = [];
  const seen = new Map<string, number>();
  rows.forEach((row, i) => {
    const cell = (c: number | null) => (c === null ? "" : (row[c] ?? "").trim());
    const date = parseDate(cell(cols.date))?.slice(0, 10) ?? null;
    let amount: number | null = null;
    if (cols.amount !== null) amount = parseMoney(cell(cols.amount), currency);
    else {
      const d = parseMoney(cell(cols.debit), currency);
      const c = parseMoney(cell(cols.credit), currency);
      if (d !== null || c !== null) amount = (c ?? 0) - Math.abs(d ?? 0);
    }
    if (!date || amount === null) {
      if (row.some((x) => x.trim())) skipped.push(i);
      return;
    }
    if (opts.invert) amount = -amount;
    const payee = cell(cols.payee);
    // Identical rows in one file (two coffees on the same day) stay distinct.
    const k0 = `${date}|${amount}|${payee.toLowerCase()}`;
    const n = (seen.get(k0) ?? 0) + 1;
    seen.set(k0, n);
    txns.push({ date, amount, payee, category: cell(cols.category), notes: cols.notes !== cols.payee ? cell(cols.notes) : "", importKey: `${k0}|${n}` });
  });
  return { txns, skipped };
}

/** Learns categories from past transactions: the most recent category used for the same payee. */
export function categoryGuesser(txns: Transaction[]): (payee: string) => string {
  const map = new Map<string, string>();
  const sorted = [...txns].filter((t) => !t.deletedAt && t.category && t.payee).sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const t of sorted) map.set(t.payee.trim().toLowerCase(), t.category);
  return (payee) => map.get(payee.trim().toLowerCase()) ?? "";
}

export const toLocal = (ts: number) => toLocalDate(new Date(ts));
export const daysBetween = (a: LocalDate, b: LocalDate) => Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86_400_000);
