import { useMemo, useState } from "react";
import { Button, Dialog } from "@/design/ui";
import { financeIndex, financeSettings, importTransactions, useData } from "@/data/store";
import { parseCsv } from "@/domain/database";
import { categoryGuesser, guessColumns, planTxnImport, type TxnColumns } from "@/domain/finance";
import { COMMON_CURRENCIES, formatMoney, parseMoney, toDecimalString } from "@/domain/money";
import type { Id } from "@/domain/types";
import { toast } from "@/state/toasts";

export function useFinance() {
  const accounts = useData((s) => s.tables.accounts);
  useData((s) => s.versions.accounts);
  useData((s) => s.versions.transactions);
  useData((s) => s.versions.budgets);
  useData((s) => s.versions.recurring);
  useData((s) => s.versions.savingsGoals);
  // Workspace settings (base currency, rates) live on the workspace record.
  useData((s) => s.workspaces);
  return { accounts, index: financeIndex(), fx: financeSettings() };
}

/** Signed amount with colour: green in, default out. */
export function Money({ amount, currency, sign, compact }: { amount: number; currency: string; sign?: boolean; compact?: boolean }) {
  return <span className="tabular mod-money" data-in={amount > 0 || undefined}>{formatMoney(amount, currency, { sign, compact })}</span>;
}

/** Text input for a money amount; commits minor units on blur / Enter. */
export function MoneyInput({ value, currency, onCommit, ariaLabel, placeholder, className }: {
  value: number | null; currency: string; onCommit: (minor: number | null) => void; ariaLabel: string; placeholder?: string; className?: string;
}) {
  const [text, setText] = useState(value === null ? "" : toDecimalString(value, currency));
  const [bad, setBad] = useState(false);
  const commit = () => {
    if (!text.trim()) return void (setBad(false), onCommit(null));
    const v = parseMoney(text, currency);
    setBad(v === null);
    if (v !== null) onCommit(v);
  };
  return (
    <input className={className ?? "input tabular mod-money-input"} value={text} aria-label={ariaLabel} aria-invalid={bad || undefined} placeholder={placeholder ?? "0.00"} inputMode="decimal"
      onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
  );
}

export function CurrencySelect({ value, onChange, ariaLabel = "Currency" }: { value: string; onChange: (c: string) => void; ariaLabel?: string }) {
  const opts = COMMON_CURRENCIES.includes(value) ? COMMON_CURRENCIES : [value, ...COMMON_CURRENCIES];
  return (
    <select className="input mod-currency" value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)}>
      {opts.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
  );
}

/** CSV import: pick the account, check the column mapping and preview, then import. Re-importing the same file skips rows already added. */
export function ImportDialog({ text, fileName, onClose }: { text: string; fileName: string; onClose: () => void }) {
  const accounts = useData((s) => s.tables.accounts);
  const live = [...accounts.values()].filter((a) => !a.deletedAt && !a.archivedAt);
  const table = useMemo(() => parseCsv(text).filter((r) => r.some((c) => c.trim())), [text]);
  const header = table[0] ?? [];
  const [cols, setCols] = useState<TxnColumns>(() => guessColumns(header));
  const [accountId, setAccountId] = useState<Id | null>(live[0]?.id ?? null);
  const [invert, setInvert] = useState(false);
  const currency = (accountId && accounts.get(accountId)?.currency) || financeSettings().baseCurrency;
  const plan = useMemo(() => planTxnImport(table.slice(1), cols, currency, { invert }), [table, cols, currency, invert]);
  const guess = useMemo(() => categoryGuesser(financeIndex().all), []);
  const colSelect = (key: keyof TxnColumns, label: string, optional = true) => (
    <label className="db-field"><span className="faint">{label}</span>
      <select className="input" value={cols[key] ?? ""} aria-label={label} onChange={(e) => setCols({ ...cols, [key]: e.target.value === "" ? null : Number(e.target.value) })}>
        {optional && <option value="">—</option>}
        {header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
      </select>
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Import ${fileName}`} className="mod-dialog mod-dialog-wide"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!plan.txns.length} onClick={() => {
          const rows = plan.txns.map((t) => ({ ...t, category: t.category || guess(t.payee) }));
          const r = importTransactions(rows, accountId, currency);
          toast({ title: `Imported ${r.added} transaction${r.added === 1 ? "" : "s"}`, description: r.duplicates ? `${r.duplicates} already imported were skipped.` : undefined, tone: "success" });
          onClose();
        }}>Import {plan.txns.length}</Button>
      </>}>
      <div className="dialog-body mod-form">
        <div className="mod-form-grid">
          <label className="db-field"><span className="faint">Into account</span>
            <select className="input" value={accountId ?? ""} aria-label="Account" onChange={(e) => setAccountId(e.target.value || null)}>
              <option value="">No account</option>
              {live.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </select>
          </label>
          {colSelect("date", "Date", false)}
          {colSelect("amount", "Amount")}
          {cols.amount === null && colSelect("debit", "Money out")}
          {cols.amount === null && colSelect("credit", "Money in")}
          {colSelect("payee", "Payee / description")}
          {colSelect("category", "Category")}
        </div>
        <label className="mod-check faint"><input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} /> Flip signs (the file shows spending as positive numbers)</label>
        <div className="mod-import-preview" role="table" aria-label="Preview">
          {plan.txns.slice(0, 8).map((t, i) => (
            <div key={i} className="mod-import-row" role="row">
              <span className="tabular faint">{t.date}</span>
              <span className="truncate">{t.payee || "—"}</span>
              <span className="faint truncate">{t.category || guess(t.payee) || ""}</span>
              <Money amount={t.amount} currency={currency} />
            </div>
          ))}
        </div>
        <p className="faint mod-hint">
          {plan.txns.length} rows ready{plan.skipped.length ? ` · ${plan.skipped.length} skipped (no readable date or amount: rows ${plan.skipped.slice(0, 5).map((i) => i + 2).join(", ")}${plan.skipped.length > 5 ? "…" : ""})` : ""}.
          {" "}Amounts are read exactly as written; nothing is rounded except extra decimal places. Categories are suggested from past transactions with the same payee.
        </p>
      </div>
    </Dialog>
  );
}
