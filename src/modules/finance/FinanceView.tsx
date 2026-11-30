import { useMemo, useRef, useState } from "react";
import { Upload, Wallet } from "lucide-react";
import { Button, EmptyState, Segmented } from "@/design/ui";
import { createAccount, postRecurring, useData } from "@/data/store";
import { today } from "@/domain/dates";
import {
  accountBalance, budgetStatus, cashFlow, dueDates, isLiability, lastMonths, monthLabel, monthlyAmount, monthOf, netWorthHistory, savingsProgress, spendingByCategory,
} from "@/domain/finance";
import { convert, formatMoney } from "@/domain/money";
import type { Transaction } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import type { FinanceView as View } from "@/app/routes";
import { ProgressBar } from "../projects/projectUi";
import { Bars, HBars, Stat } from "../common/ui6";
import { ImportDialog, Money, useFinance } from "./financeUi";
import { Transactions } from "./Transactions";
import { Accounts, Budgets, Recurring } from "./FinancePanels";
import "../common/modules.css";

const TABS: Array<{ id: View; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "transactions", label: "Transactions" },
  { id: "budgets", label: "Budgets" },
  { id: "recurring", label: "Recurring" },
  { id: "accounts", label: "Accounts & settings" },
];

export type Scope = "all" | "personal" | "business";
export const scopeFilter = (s: Scope) => (s === "all" ? undefined : (t: Pick<Transaction, "business">) => (s === "business" ? t.business : !t.business));

export default function FinanceView({ view, accountId, scrollKey }: { view: View; accountId?: string; scrollKey: string }) {
  const [importing, setImporting] = useState<{ text: string; name: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <PaneHeader
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}><Upload strokeWidth={1.75} /> Import CSV</Button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden aria-label="Import CSV file" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) setImporting({ text: await f.text(), name: f.name });
            }} />
          </>
        }
      />
      <div className="view-toolbar" role="tablist" aria-label="Finance views">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={view === t.id} className="view-tab" onClick={() => navigate({ kind: "finance", view: t.id })}>{t.label}</button>)}
      </div>
      {view === "transactions" ? (
        <Transactions accountId={accountId ?? null} scrollKey={scrollKey} />
      ) : (
        <PaneBody scrollKey={scrollKey}>
          {view === "overview" ? <Overview /> : view === "budgets" ? <Budgets /> : view === "recurring" ? <Recurring /> : <Accounts />}
        </PaneBody>
      )}
      {importing && <ImportDialog text={importing.text} fileName={importing.name} onClose={() => setImporting(null)} />}
    </>
  );
}

function Overview() {
  const { accounts, index, fx } = useFinance();
  const budgets = useData((s) => s.tables.budgets);
  const recurring = useData((s) => s.tables.recurring);
  const goals = useData((s) => s.tables.savingsGoals);
  const [scope, setScope] = useState<Scope>("all");
  const t = today();
  const month = monthOf(t);
  const months = lastMonths(t, 12);
  const filter = scopeFilter(scope);
  const base = fx.baseCurrency;
  const liveAccounts = [...accounts.values()].filter((a) => !a.deletedAt);

  const flow = useMemo(() => cashFlow(index.all, months, fx, filter), [index, fx, scope, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const spend = useMemo(() => spendingByCategory(index.all, `${month}-01`, t, fx, filter), [index, fx, scope, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const worth = useMemo(() => netWorthHistory(liveAccounts, index, months, fx), [index, accounts, fx, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const bstatus = budgetStatus([...budgets.values()], index.all, month, fx);
  const live = [...recurring.values()].filter((r) => !r.deletedAt && r.active);
  const due = live.filter((r) => dueDates(r, t, 1).length);
  const subs = live.filter((r) => r.kind === "subscription");
  const subsMonthly = subs.reduce((s, r) => s - (convert(monthlyAmount(r), r.currency, base, fx) ?? 0), 0);
  const thisMonth = flow.flows[flow.flows.length - 1]!;
  const net = worth.points[worth.points.length - 1]!;
  const missing = new Set([...flow.missing, ...worth.missing, ...spend.missing]);
  const rate = thisMonth.income ? (thisMonth.income - thisMonth.expense) / thisMonth.income : null;

  if (!liveAccounts.length && !index.all.length) {
    return (
      <EmptyState icon={Wallet} title="Track your money, privately"
        actions={<>
          <Button variant="secondary" onClick={() => (createAccount({ name: "Everyday account" }), navigate({ kind: "finance", view: "accounts" }))}>Add an account</Button>
          <Button variant="ghost" onClick={() => navigate({ kind: "finance", view: "transactions" })}>Add a transaction</Button>
        </>}>
        Income, spending, budgets, subscriptions and net worth, with exact decimal maths. Import a bank CSV or add transactions by hand. Base doesn't connect to banks; nothing leaves this device.
      </EmptyState>
    );
  }

  return (
    <div className="mod-page">
      <div className="mod-filters">
        <Segmented<Scope> label="Scope" value={scope} onChange={setScope} options={[{ value: "all", label: "All" }, { value: "personal", label: "Personal" }, { value: "business", label: "Business" }]} />
        <span className="faint mod-hint">Amounts in {base}{Object.keys(fx.rates).length ? " (converted with your rates)" : ""}.</span>
      </div>
      {missing.size > 0 && (
        <div className="template-banner">No exchange rate for {[...missing].join(", ")}; those amounts are left out of totals. <button className="home-more" onClick={() => navigate({ kind: "finance", view: "accounts" })}>Add rates</button></div>
      )}
      <div className="mod-stats">
        <Stat label="Net worth" value={formatMoney(net.net, base)} sub={`${formatMoney(net.assets, base, { compact: true })} assets · ${formatMoney(net.liabilities, base, { compact: true })} owed`} tone={net.net < 0 ? "danger" : undefined} />
        <Stat label={`Income, ${monthLabel(month, "long")}`} value={formatMoney(thisMonth.income, base)} />
        <Stat label="Spending this month" value={formatMoney(thisMonth.expense, base)} />
        <Stat label="Saved this month" value={formatMoney(thisMonth.income - thisMonth.expense, base)} sub={rate !== null ? `${Math.round(rate * 100)}% of income` : undefined} tone={thisMonth.income - thisMonth.expense < 0 ? "danger" : "success"} />
        <Stat label="Subscriptions" value={`${formatMoney(subsMonthly, base)}/mo`} sub={`${subs.length} active`} />
      </div>
      <div className="mod-grid">
        <section className="mod-card mod-card-wide">
          <div className="goal-section-head"><h3>Cash flow, 12 months</h3></div>
          <Bars ariaLabel="Income and spending per month" data={flow.flows.map((f) => ({ label: monthLabel(f.month), values: [f.income, f.expense] }))}
            series={[{ name: "Income", color: "var(--success)" }, { name: "Spending", color: "var(--danger)" }]} format={(n) => formatMoney(n, base)} />
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Spending this month</h3><button className="home-more" onClick={() => navigate({ kind: "finance", view: "transactions" })}>Transactions</button></div>
          {spend.rows.length ? (
            <HBars ariaLabel="Spending by category" rows={spend.rows.slice(0, 8).map((r) => ({ key: r.category, label: r.category, value: r.amount }))} format={(n) => formatMoney(n, base)} />
          ) : <div className="faint mod-links-empty">No spending recorded this month.</div>}
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Budgets, {monthLabel(month, "long")}</h3><button className="home-more" onClick={() => navigate({ kind: "finance", view: "budgets" })}>Edit</button></div>
          {bstatus.length ? bstatus.map((b) => (
            <div key={b.budget.id} className="mod-budget-line">
              <span className="truncate">{b.budget.category}</span>
              <ProgressBar ratio={Math.min(1, b.ratio)} color={b.ratio > 1 ? "var(--danger)" : b.ratio > 0.85 ? "var(--warning)" : undefined} />
              <span className="tabular faint">{formatMoney(b.spent, b.budget.currency, { compact: true })} / {formatMoney(b.budget.amount, b.budget.currency, { compact: true })}</span>
            </div>
          )) : <div className="faint mod-links-empty">No budgets yet. Set monthly limits per category.</div>}
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Net worth</h3></div>
          <Bars maxLabels={6} ariaLabel="Assets and liabilities at the end of each month" data={worth.points.map((p) => ({ label: monthLabel(p.month), values: [p.assets, p.liabilities], title: `${monthLabel(p.month, "long")}: net ${formatMoney(p.net, base)}` }))}
            series={[{ name: "Assets", color: "var(--accent)" }, { name: "Liabilities", color: "var(--warning)" }]} format={(n) => formatMoney(n, base)} />
        </section>
        <section className="mod-card">
          <div className="goal-section-head">
            <h3>Due recurring</h3>
            {due.length > 0 && <button className="home-more" onClick={() => {
              const n = postRecurring(due.map((r) => r.id));
              toast({ title: `Recorded ${n} payment${n === 1 ? "" : "s"}`, tone: "success" });
            }}>Record all</button>}
          </div>
          {due.length ? due.map((r) => (
            <div key={r.id} className="mod-budget-line">
              <span className="truncate">{r.name}</span>
              <span className="faint tabular">{r.nextDate}</span>
              <Money amount={r.amount} currency={r.currency} />
            </div>
          )) : <div className="faint mod-links-empty">Nothing due. Upcoming: {live.sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1)).slice(0, 2).map((r) => `${r.name} ${r.nextDate}`).join(", ") || "none"}.</div>}
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Savings goals</h3><button className="home-more" onClick={() => navigate({ kind: "finance", view: "accounts" })}>Manage</button></div>
          {[...goals.values()].filter((g) => !g.deletedAt).map((g) => {
            const p = savingsProgress(g, accounts, index, fx);
            return (
              <div key={g.id} className="mod-budget-line">
                <span className="truncate">{g.name}</span>
                <ProgressBar ratio={p.ratio} color={g.color} />
                <span className="tabular faint">{Math.round(p.ratio * 100)}% of {formatMoney(g.target, g.currency, { compact: true })}</span>
              </div>
            );
          })}
          {![...goals.values()].some((g) => !g.deletedAt) && <div className="faint mod-links-empty">No savings goals yet.</div>}
        </section>
        <section className="mod-card">
          <div className="goal-section-head"><h3>Accounts</h3><button className="home-more" onClick={() => navigate({ kind: "finance", view: "accounts" })}>All</button></div>
          {liveAccounts.filter((a) => !a.archivedAt).map((a) => (
            <button key={a.id} className="mod-budget-line mod-link-row" onClick={() => navigate({ kind: "finance", view: "transactions", accountId: a.id })}>
              <span className="truncate"><span className="tag-dot" style={{ background: a.color }} /> {a.name}{isLiability(a.type) ? <span className="faint"> · owed</span> : null}</span>
              <span />
              <Money amount={accountBalance(a, index.byAccount.get(a.id) ?? [])} currency={a.currency} />
            </button>
          ))}
        </section>
      </div>
    </div>
  );
}
