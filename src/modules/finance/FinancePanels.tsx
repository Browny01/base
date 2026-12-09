import { ReferenceRate } from "./ReferenceRate";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { Button, ContextMenu, IconButton } from "@/design/ui";
import {
  addValuation, createAccount, createRecurring, createSavingsGoal, deleteAccount, patchRecord, postRecurring, setBudget, setFinanceSettings, softDelete, useData,
} from "@/data/store";
import { formatDueDate, today } from "@/domain/dates";
import {
  ACCOUNT_TYPES, accountBalance, accountTypeLabel, addMonthsTo, budgetStatus, dueDates, EXPENSE_CATEGORIES, isLiability, monthLabel, monthlyAmount, monthOf, savingsProgress,
} from "@/domain/finance";
import { convert, formatMoney, isCurrencyCode } from "@/domain/money";
import type { AccountType, Recurrence, RecurringKind } from "@/domain/types";
import { toast } from "@/state/toasts";
import { navigate } from "@/state/ui";
import { ProgressBar } from "../projects/projectUi";
import { CurrencySelect, Money, MoneyInput, useFinance } from "./financeUi";

// ---- Budgets ---------------------------------------------------------------------

export function Budgets() {
  const { index, fx } = useFinance();
  const budgets = useData((s) => s.tables.budgets);
  const [month, setMonth] = useState(monthOf(today()));
  const [newCat, setNewCat] = useState("");
  const status = budgetStatus([...budgets.values()], index.all, month, fx).sort((a, b) => b.ratio - a.ratio);
  const total = status.reduce((s, b) => s + (convert(b.budget.amount, b.budget.currency, fx.baseCurrency, fx) ?? 0), 0);
  const spent = status.reduce((s, b) => s + (convert(b.spent, b.budget.currency, fx.baseCurrency, fx) ?? 0), 0);
  const used = new Set(status.map((b) => b.budget.category));
  const suggestions = [...new Set([...index.categories, ...EXPENSE_CATEGORIES])].filter((c) => !used.has(c) && c !== "Transfer");
  return (
    <div className="mod-page mod-narrow">
      <div className="mod-filters">
        <IconButton icon={ChevronLeft} label="Previous month" onClick={() => setMonth(addMonthsTo(month, -1))} />
        <strong className="mod-month">{monthLabel(month, "long")}</strong>
        <IconButton icon={ChevronRight} label="Next month" onClick={() => setMonth(addMonthsTo(month, 1))} />
        <span className="faint mod-hint">{formatMoney(spent, fx.baseCurrency)} of {formatMoney(total, fx.baseCurrency)} budgeted</span>
      </div>
      <div className="mod-table" role="table" aria-label="Budgets" data-kind="budgets">
        {status.map((b) => (
          <div key={b.budget.id} role="row" className="mod-row">
            <span className="mod-name truncate">{b.budget.category}</span>
            <span className="projects-progress"><ProgressBar ratio={Math.min(1, b.ratio)} color={b.ratio > 1 ? "var(--danger)" : b.ratio > 0.85 ? "var(--warning)" : undefined} /><span className="faint tabular">{Math.round(b.ratio * 100)}%</span></span>
            <span className="tabular">{formatMoney(b.spent, b.budget.currency)}</span>
            <span className="tabular" data-tone={b.remaining < 0 ? "danger" : undefined}>{b.remaining < 0 ? `${formatMoney(-b.remaining, b.budget.currency)} over` : `${formatMoney(b.remaining, b.budget.currency)} left`}</span>
            <span className="mod-row-end">
              <MoneyInput value={b.budget.amount} currency={b.budget.currency} ariaLabel={`Monthly budget for ${b.budget.category}`} onCommit={(v) => setBudget(b.budget.category, v ?? 0, b.budget.currency)} />
              <IconButton icon={X} size="sm" label={`Remove budget for ${b.budget.category}`} tooltip={false} onClick={() => setBudget(b.budget.category, 0)} />
            </span>
          </div>
        ))}
      </div>
      <div className="mod-addtxn">
        <input className="input" list="mod-budget-cats" placeholder="Category" aria-label="Budget category" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
        <datalist id="mod-budget-cats">{suggestions.map((c) => <option key={c} value={c} />)}</datalist>
        <MoneyInput key={newCat} value={null} currency={fx.baseCurrency} ariaLabel="Monthly limit" placeholder={`Monthly limit (${fx.baseCurrency})`} onCommit={(v) => {
          if (newCat.trim() && v) (setBudget(newCat.trim(), v), setNewCat(""));
        }} />
        <span className="faint mod-hint">Enter a category and a monthly limit, then press Enter.</span>
      </div>
    </div>
  );
}

// ---- Recurring and subscriptions -----------------------------------------------------

const FREQS: Array<{ id: Recurrence["freq"]; label: string }> = [
  { id: "weekly", label: "Weekly" }, { id: "monthly", label: "Monthly" }, { id: "yearly", label: "Yearly" }, { id: "daily", label: "Daily" },
];

export function Recurring() {
  const { accounts, fx } = useFinance();
  const recurring = useData((s) => s.tables.recurring);
  const t = today();
  const list = [...recurring.values()].filter((r) => !r.deletedAt).sort((a, b) => Number(b.active) - Number(a.active) || (a.nextDate < b.nextDate ? -1 : 1));
  const due = list.filter((r) => r.active && dueDates(r, t, 1).length);
  const monthlyOut = list.filter((r) => r.active && r.amount < 0).reduce((s, r) => s - (convert(monthlyAmount(r), r.currency, fx.baseCurrency, fx) ?? 0), 0);
  const monthlyIn = list.filter((r) => r.active && r.amount > 0).reduce((s, r) => s + (convert(monthlyAmount(r), r.currency, fx.baseCurrency, fx) ?? 0), 0);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RecurringKind>("subscription");
  const [freq, setFreq] = useState<Recurrence["freq"]>("monthly");
  const [next, setNext] = useState(t);
  return (
    <div className="mod-page mod-narrow">
      <div className="mod-filters">
        <span className="mod-hint">Out {formatMoney(monthlyOut, fx.baseCurrency)}/month · in {formatMoney(monthlyIn, fx.baseCurrency)}/month · {formatMoney(monthlyOut * 12, fx.baseCurrency)} a year in costs</span>
        {due.length > 0 && <Button size="sm" variant="primary" onClick={() => {
          const n = postRecurring(due.map((r) => r.id));
          toast({ title: `Recorded ${n} payment${n === 1 ? "" : "s"}`, description: "Added to transactions.", tone: "success" });
        }}>Record {due.length} due</Button>}
      </div>
      <div className="mod-addtxn" aria-label="Add recurring item">
        <select className="input" value={kind} aria-label="Kind" onChange={(e) => setKind(e.target.value as RecurringKind)}>
          <option value="subscription">Subscription</option><option value="bill">Bill</option><option value="income">Income</option>
        </select>
        <input className="input mod-addtxn-payee" placeholder="Name, e.g. Netflix, Rent, Salary" aria-label="Recurring name" value={name} onChange={(e) => setName(e.target.value)} />
        <select className="input" value={freq} aria-label="Frequency" onChange={(e) => setFreq(e.target.value as Recurrence["freq"])}>{FREQS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
        <input type="date" className="input" value={next} aria-label="Next date" onChange={(e) => setNext(e.target.value || t)} />
        <MoneyInput key={`${name}:${kind}`} value={null} currency={fx.baseCurrency} ariaLabel="Recurring amount" placeholder={`Amount (${fx.baseCurrency})`} onCommit={(v) => {
          if (!name.trim() || !v) return;
          createRecurring({ name, kind, amount: kind === "income" ? Math.abs(v) : -Math.abs(v), recurrence: { freq, interval: 1, from: "due" }, nextDate: next });
          setName("");
        }} />
      </div>
      <div className="mod-table" role="table" aria-label="Recurring" data-kind="recurring">
        {list.map((r) => {
          const isDue = r.active && dueDates(r, t, 1).length > 0;
          return (
            <ContextMenu key={r.id} items={[
              { label: r.active ? "Pause" : "Resume", onSelect: () => patchRecord("recurring", r.id, { active: !r.active }, r.active ? "Pause" : "Resume") },
              { label: "Record due now", disabled: !isDue, onSelect: () => postRecurring([r.id]) },
              { type: "separator" },
              { label: "Delete", danger: true, onSelect: () => softDelete("recurring", [r.id], "Delete recurring item") },
            ]}>
              <div role="row" className="mod-row" data-off={!r.active || undefined}>
                <span className="mod-name"><span className="truncate">{r.name}</span><span className="chip">{r.kind === "subscription" ? "Subscription" : r.kind === "bill" ? "Bill" : "Income"}</span></span>
                <span className="faint">{FREQS.find((f) => f.id === r.recurrence.freq)?.label}{r.recurrence.interval > 1 ? ` ×${r.recurrence.interval}` : ""}</span>
                <span className="tabular" data-tone={isDue ? "danger" : undefined}>{r.active ? (isDue ? `Due ${formatDueDate(r.nextDate, t)}` : formatDueDate(r.nextDate, t)) : "Paused"}</span>
                <select className="input mod-compact" value={r.accountId ?? ""} aria-label={`Account for ${r.name}`} onChange={(e) => patchRecord("recurring", r.id, { accountId: e.target.value || null, currency: accounts.get(e.target.value)?.currency ?? r.currency }, "Set account")}>
                  <option value="">No account</option>
                  {[...accounts.values()].filter((a) => !a.deletedAt).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <span className="mod-row-end"><Money amount={r.amount} currency={r.currency} /><span className="faint tabular mod-per-month">{formatMoney(monthlyAmount(r), r.currency, { compact: true })}/mo</span></span>
              </div>
            </ContextMenu>
          );
        })}
        {!list.length && <div className="faint mod-links-empty">Add subscriptions, bills and regular income. Due items can be recorded as transactions in one click.</div>}
      </div>
    </div>
  );
}

// ---- Accounts, savings goals and settings ---------------------------------------------

export function Accounts() {
  const { accounts, index, fx } = useFinance();
  const goals = useData((s) => s.tables.savingsGoals);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("checking");
  const [currency, setCurrency] = useState(fx.baseCurrency);
  const [goalName, setGoalName] = useState("");
  const [rateCode, setRateCode] = useState("");
  const live = [...accounts.values()].filter((a) => !a.deletedAt).sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || a.sortKey - b.sortKey);
  const usedCurrencies = new Set(live.map((a) => a.currency));
  const t = today();
  return (
    <div className="mod-page mod-narrow">
      <section className="goal-section">
        <div className="goal-section-head"><h3>Accounts</h3></div>
        <div className="mod-table" role="table" aria-label="Accounts" data-kind="accounts">
          {live.map((a) => {
            const bal = accountBalance(a, index.byAccount.get(a.id) ?? []);
            const valued = ACCOUNT_TYPES.find((x) => x.id === a.type)?.valued;
            return (
              <ContextMenu key={a.id} items={[
                { label: "Show transactions", onSelect: () => navigate({ kind: "finance", view: "transactions", accountId: a.id }) },
                { label: a.business ? "Mark as personal" : "Mark as business", onSelect: () => patchRecord("accounts", a.id, { business: !a.business }, "Toggle business") },
                { label: a.archivedAt ? "Unarchive" : "Archive", onSelect: () => patchRecord("accounts", a.id, { archivedAt: a.archivedAt ? null : Date.now() }, a.archivedAt ? "Unarchive" : "Archive") },
                { type: "separator" },
                { label: "Delete account and its transactions", icon: Trash2, danger: true, onSelect: () => (deleteAccount(a.id), toast({ title: `Deleted “${a.name}”`, description: "Restore it from the trash." })) },
              ]}>
                <div role="row" className="mod-row" data-off={!!a.archivedAt || undefined}>
                  <span className="mod-name"><span className="tag-dot" style={{ background: a.color }} />
                    <input className="mod-inline" defaultValue={a.name} aria-label="Account name" onBlur={(e) => e.target.value.trim() && e.target.value !== a.name && patchRecord("accounts", a.id, { name: e.target.value.trim() }, "Rename account")} />
                    {a.business && <span className="chip">Business</span>}
                  </span>
                  <select className="input mod-compact" value={a.type} aria-label={`Type of ${a.name}`} onChange={(e) => patchRecord("accounts", a.id, { type: e.target.value as AccountType }, "Set type")}>
                    {ACCOUNT_TYPES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                  <span className="faint">{a.currency}{isLiability(a.type) ? " · owed" : ""}</span>
                  <span className="habit-form-inline">
                    <span className="faint">Opening</span>
                    <MoneyInput value={a.opening} currency={a.currency} ariaLabel={`Opening balance of ${a.name}`} onCommit={(v) => v !== null && v !== a.opening && patchRecord("accounts", a.id, { opening: v }, "Set opening balance")} />
                    {valued && <ValueInput onCommit={(v) => addValuation(a.id, t, v)} currency={a.currency} name={a.name} />}
                  </span>
                  <span className="mod-row-end"><Money amount={bal} currency={a.currency} /></span>
                </div>
              </ContextMenu>
            );
          })}
        </div>
        <div className="mod-addtxn" aria-label="Add account">
          <input className="input mod-addtxn-payee" placeholder="Account name" aria-label="New account name" value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && name.trim() && (createAccount({ name, type, currency, business: false }), setName(""))} />
          <select className="input" value={type} aria-label="New account type" onChange={(e) => setType(e.target.value as AccountType)}>{ACCOUNT_TYPES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          <CurrencySelect value={currency} onChange={setCurrency} ariaLabel="New account currency" />
          <Button size="sm" variant="primary" disabled={!name.trim()} onClick={() => (createAccount({ name, type, currency }), setName(""))}><Plus strokeWidth={1.75} /> Add account</Button>
        </div>
        <p className="faint mod-hint">Credit cards and loans hold negative balances (what you owe). Investments and property use the latest value you enter. Types: {ACCOUNT_TYPES.map((x) => accountTypeLabel(x.id)).join(", ")}.</p>
      </section>

      <section className="goal-section">
        <div className="goal-section-head"><h3>Savings goals</h3></div>
        {[...goals.values()].filter((g) => !g.deletedAt).map((g) => {
          const p = savingsProgress(g, accounts, index, fx);
          return (
            <div key={g.id} className="mod-row mod-goal-row">
              <span className="mod-name"><span className="tag-dot" style={{ background: g.color }} /><input className="mod-inline" defaultValue={g.name} aria-label="Savings goal name" onBlur={(e) => e.target.value.trim() && patchRecord("savingsGoals", g.id, { name: e.target.value.trim() }, "Rename")} /></span>
              <span className="projects-progress"><ProgressBar ratio={p.ratio} color={g.color} /><span className="faint tabular">{formatMoney(p.saved, g.currency, { compact: true })}</span></span>
              <span className="habit-form-inline"><span className="faint">Target</span><MoneyInput value={g.target} currency={g.currency} ariaLabel={`Target for ${g.name}`} onCommit={(v) => v && patchRecord("savingsGoals", g.id, { target: v }, "Set target")} /></span>
              <select className="input mod-compact" value={g.accountId ?? ""} aria-label={`Account for ${g.name}`} onChange={(e) => patchRecord("savingsGoals", g.id, { accountId: e.target.value || null }, "Set account")}>
                <option value="">Track manually</option>
                {live.map((a) => <option key={a.id} value={a.id}>Follow {a.name}</option>)}
              </select>
              <span className="mod-row-end">
                {!g.accountId && <MoneyInput value={g.saved} currency={g.currency} ariaLabel={`Saved so far for ${g.name}`} onCommit={(v) => v !== null && patchRecord("savingsGoals", g.id, { saved: v }, "Update saved")} />}
                <IconButton icon={X} size="sm" label={`Delete ${g.name}`} tooltip={false} onClick={() => softDelete("savingsGoals", [g.id], "Delete savings goal")} />
              </span>
            </div>
          );
        })}
        <div className="mod-addtxn">
          <input className="input mod-addtxn-payee" placeholder="Savings goal, e.g. Emergency fund" aria-label="New savings goal" value={goalName} onChange={(e) => setGoalName(e.target.value)} />
          <MoneyInput key={goalName} value={null} currency={fx.baseCurrency} ariaLabel="Savings target" placeholder={`Target (${fx.baseCurrency})`} onCommit={(v) => {
            if (goalName.trim() && v) (createSavingsGoal({ name: goalName, target: v }), setGoalName(""));
          }} />
        </div>
      </section>

      <section className="goal-section">
        <div className="goal-section-head"><h3>Currency</h3></div>
        <div className="habit-form">
          <div className="habit-form-row"><span>Base currency</span><CurrencySelect value={fx.baseCurrency} ariaLabel="Base currency" onChange={(c) => void setFinanceSettings({ baseCurrency: c })} /></div>
          {[...new Set([...usedCurrencies, ...Object.keys(fx.rates)])].filter((c) => c !== fx.baseCurrency).map((c) => (
            <div key={c} className="habit-form-row"><span>1 {c} =</span>
              <span className="habit-form-inline">
                <input key={fx.rates[c] ?? ""} className="input tabular" style={{ width: 120 }} defaultValue={fx.rates[c] ?? ""} placeholder="rate" aria-label={`Rate for ${c}`}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && !/^\d+(\.\d{1,12})?$/.test(v)) return toast({ title: "Use a plain decimal rate, e.g. 0.6543", tone: "danger" });
                    const rates = { ...fx.rates };
                    if (v) rates[c] = v;
                    else delete rates[c];
                    void setFinanceSettings({ rates });
                  }} />
                <span className="faint">{fx.baseCurrency}{!fx.rates[c] ? " · missing: totals leave these out" : ""}</span>
                <ReferenceRate quote={c} base={fx.baseCurrency} apply={(rate) => void setFinanceSettings({ rates: { ...fx.rates, [c]: rate } })} />
              </span>
            </div>
          ))}
          <div className="habit-form-row"><span>Add a rate</span>
            <span className="habit-form-inline">
              <input className="input" style={{ width: 80 }} placeholder="EUR" aria-label="Currency code" value={rateCode} onChange={(e) => setRateCode(e.target.value.toUpperCase().slice(0, 3))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && isCurrencyCode(rateCode) && rateCode !== fx.baseCurrency) (void setFinanceSettings({ rates: { ...fx.rates, [rateCode]: fx.rates[rateCode] ?? "" } }), setRateCode(""));
                }} />
              <span className="faint">Enter rates manually or request a reference rate from Frankfurter.</span>
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

function ValueInput({ onCommit, currency, name }: { onCommit: (v: number) => void; currency: string; name: string }) {
  return (
    <>
      <span className="faint">Value today</span>
      <MoneyInput value={null} currency={currency} ariaLabel={`Current value of ${name}`} placeholder="Update" onCommit={(v) => v !== null && onCommit(v)} />
    </>
  );
}
