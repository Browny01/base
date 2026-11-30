import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowLeftRight, Briefcase, Download, Receipt, Search, Trash2 } from "lucide-react";
import { Button, ContextMenu, Dialog, DropdownMenu, EmptyState, Segmented } from "@/design/ui";
import { createTransaction, createTransfer, deleteTransactions, financeSettings, updateTransaction, useData } from "@/data/store";
import { formatDueDate, today } from "@/domain/dates";
import { accountBalance, EXPENSE_CATEGORIES, INCOME_CATEGORIES, isTransfer, TRANSFER } from "@/domain/finance";
import { formatMoney, parseMoney, toDecimalString } from "@/domain/money";
import { toCsv } from "@/domain/database";
import type { Id, Transaction } from "@/domain/types";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";
import { runUndo } from "@/app/actions";
import { PaneBody, usePane } from "@/app/shell/Pane";
import { useNewShortcut } from "../common/ui6";
import { CurrencySelect, Money, MoneyInput, useFinance } from "./financeUi";

type Kind = "expense" | "income" | "transfer";

export function Transactions({ accountId, scrollKey }: { accountId: Id | null; scrollKey: string }) {
  const { accounts, index } = useFinance();
  const people = useData((s) => s.tables.people);
  const projects = useData((s) => s.tables.projects);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const payeeRef = useRef<HTMLInputElement>(null);
  const { focused } = usePane();
  useNewShortcut(focused, () => payeeRef.current?.focus());

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return index.all.filter((t) =>
      (!accountId || t.accountId === accountId) && (!category || t.category === category) &&
      (!needle || t.payee.toLowerCase().includes(needle) || t.notes.toLowerCase().includes(needle) || t.category.toLowerCase().includes(needle)));
  }, [index, accountId, q, category]);

  const v = useVirtualizer({ count: rows.length, getScrollElement: () => bodyRef.current, estimateSize: () => 38, overscan: 16, paddingEnd: 48, getItemKey: (i) => rows[i]!.id });
  const acc = accountId ? accounts.get(accountId) : undefined;
  const live = [...accounts.values()].filter((a) => !a.deletedAt && !a.archivedAt);
  const cats = [...new Set([...index.categories, ...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])].filter((c) => c !== TRANSFER);

  const exportCsv = () => {
    const csv = toCsv(["Date", "Payee", "Category", "Account", "Amount", "Currency", "Business", "Notes"],
      rows.map((t) => [t.date, t.payee, t.category, t.accountId ? accounts.get(t.accountId)?.name ?? "" : "", toDecimalString(t.amount, t.currency), t.currency, t.business ? "yes" : "", t.notes]));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `transactions-${today()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="mod-filters mod-filters-bar">
        <DropdownMenu trigger={<button className="prop-btn">{acc ? acc.name : "All accounts"}</button>}
          items={[{ label: "All accounts", checked: !accountId, onSelect: () => navigate({ kind: "finance", view: "transactions" }) }, ...live.map((a) => ({ label: a.name, checked: a.id === accountId, onSelect: () => navigate({ kind: "finance", view: "transactions", accountId: a.id }) }))]} />
        <DropdownMenu trigger={<button className="prop-btn">{category ?? "All categories"}</button>}
          items={[{ label: "All categories", checked: !category, onSelect: () => setCategory(null) }, ...[...index.categories].map((c) => ({ label: c, checked: category === c, onSelect: () => setCategory(c) }))]} />
        <span className="mod-search"><Search size={13} strokeWidth={1.75} /><input placeholder="Search payee, notes" aria-label="Search transactions" value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <span className="view-count tabular">{rows.length.toLocaleString()}{acc && <> · balance <Money amount={accountBalance(acc, index.byAccount.get(acc.id) ?? [])} currency={acc.currency} /></>}</span>
        <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!rows.length}><Download strokeWidth={1.75} /> Export</Button>
      </div>
      <AddTransaction payeeRef={payeeRef} defaultAccount={accountId ?? live[0]?.id ?? null} categories={cats} />
      <PaneBody scrollKey={scrollKey} bodyRef={bodyRef}>
        {!rows.length ? (
          <EmptyState icon={Receipt} title={q || category ? "No matches" : "No transactions yet"}>
            {q || category ? "Try another search." : "Add one above (press C), or import a CSV export from your bank."}
          </EmptyState>
        ) : (
          <div className="mod-table" role="table" aria-label="Transactions" data-kind="txns">
            <div className="vrows" style={{ height: v.getTotalSize() }}>
              {v.getVirtualItems().map((vi) => {
                const t = rows[vi.index]!;
                const a = t.accountId ? accounts.get(t.accountId) : undefined;
                const who = t.personId ? people.get(t.personId) : undefined;
                const proj = t.projectId ? projects.get(t.projectId) : undefined;
                return (
                  <ContextMenu key={vi.key} items={[
                    { label: "Edit", onSelect: () => setEditing(t) },
                    { label: t.business ? "Mark as personal" : "Mark as business", icon: Briefcase, onSelect: () => updateTransaction(t.id, { business: !t.business }, "Toggle business") },
                    { type: "separator" },
                    { label: "Delete", icon: Trash2, danger: true, onSelect: () => (deleteTransactions([t.id]), toast({ title: "Transaction deleted", action: { label: "Undo", run: runUndo } })) },
                  ]}>
                    <div role="row" className="mod-row" style={{ transform: `translateY(${vi.start}px)` }} onClick={() => setEditing(t)}>
                      <span className="faint tabular">{formatDueDate(t.date)}</span>
                      <span className="mod-name"><span className="truncate">{t.payee || <span className="faint">No payee</span>}</span>{t.business && <span className="chip">Business</span>}{isTransfer(t) && <ArrowLeftRight size={12} className="faint" aria-label="Transfer" />}</span>
                      <span className="faint truncate">{t.category || "—"}{proj && !proj.deletedAt ? ` · ${proj.name}` : ""}{who && !who.deletedAt ? ` · ${who.name}` : ""}</span>
                      <span className="faint truncate">{a?.name ?? ""}</span>
                      <span className="mod-amount"><Money amount={t.amount} currency={t.currency} /></span>
                    </div>
                  </ContextMenu>
                );
              })}
            </div>
          </div>
        )}
      </PaneBody>
      {editing && <EditTransaction t={editing} categories={cats} onClose={() => setEditing(null)} />}
    </>
  );
}

function AddTransaction({ payeeRef, defaultAccount, categories }: { payeeRef: React.RefObject<HTMLInputElement | null>; defaultAccount: Id | null; categories: string[] }) {
  const { accounts } = useFinance();
  const live = [...accounts.values()].filter((a) => !a.deletedAt && !a.archivedAt);
  const [kind, setKind] = useState<Kind>("expense");
  const [date, setDate] = useState(today());
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [accountId, setAccountId] = useState<Id | null>(defaultAccount);
  const [toId, setToId] = useState<Id | null>(null);
  const [business, setBusiness] = useState(false);
  const acc = accountId ? accounts.get(accountId) : undefined;
  const [currency, setCurrency] = useState(acc?.currency ?? financeSettings().baseCurrency);
  const cur = acc?.currency ?? currency;
  const parsed = amount.trim() ? parseMoney(amount, cur) : null;
  const submit = () => {
    if (parsed === null || parsed === 0) return toast({ title: "Enter an amount", description: "For example 12.50", tone: "danger" });
    const abs = Math.abs(parsed);
    if (kind === "transfer") {
      if (!accountId || !toId || accountId === toId) return toast({ title: "Pick two different accounts", tone: "danger" });
      createTransfer(accountId, toId, abs, date);
    } else {
      createTransaction({ date, payee: payee.trim(), amount: kind === "expense" ? -abs : abs, currency: cur, category, accountId, business });
    }
    setPayee("");
    setAmount("");
    payeeRef.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => e.key === "Enter" && submit();
  return (
    <div className="mod-addtxn" aria-label="Add transaction">
      <Segmented<Kind> label="Type" value={kind} onChange={setKind} options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }, { value: "transfer", label: "Transfer" }]} />
      <input type="date" className="input" value={date} aria-label="Date" onChange={(e) => setDate(e.target.value || today())} />
      {kind !== "transfer" && <input ref={payeeRef} className="input mod-addtxn-payee" placeholder={kind === "income" ? "From" : "Payee"} aria-label="Payee" value={payee} onChange={(e) => setPayee(e.target.value)} onKeyDown={onKey} />}
      <input className="input tabular mod-money-input" placeholder="0.00" aria-label="Amount" inputMode="decimal" aria-invalid={(amount.trim() !== "" && parsed === null) || undefined} value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={onKey} />
      {!acc && kind !== "transfer" && <CurrencySelect value={currency} onChange={setCurrency} />}
      {kind !== "transfer" && (
        <>
          <input className="input mod-addtxn-cat" list="mod-categories" placeholder="Category" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} onKeyDown={onKey} />
          <datalist id="mod-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </>
      )}
      <select className="input" value={accountId ?? ""} aria-label={kind === "transfer" ? "From account" : "Account"} onChange={(e) => {
        setAccountId(e.target.value || null);
        const a = accounts.get(e.target.value);
        if (a) setBusiness(a.business);
      }}>
        {kind !== "transfer" && <option value="">No account</option>}
        {live.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      {kind === "transfer" && (
        <select className="input" value={toId ?? ""} aria-label="To account" onChange={(e) => setToId(e.target.value || null)}>
          <option value="">To account…</option>
          {live.filter((a) => a.id !== accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      )}
      {kind !== "transfer" && <label className="mod-check faint"><input type="checkbox" checked={business} onChange={(e) => setBusiness(e.target.checked)} /> Business</label>}
      <Button size="sm" variant="primary" onClick={submit}>Add</Button>
    </div>
  );
}

function EditTransaction({ t: initial, categories, onClose }: { t: Transaction; categories: string[]; onClose: () => void }) {
  const t = useData((s) => s.tables.transactions.get(initial.id)) ?? initial;
  const { accounts } = useFinance();
  const people = useData((s) => s.tables.people);
  const projects = useData((s) => s.tables.projects);
  const up = (p: Partial<Transaction>, label = "Edit transaction") => updateTransaction(t.id, p, label);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={isTransfer(t) ? "Transfer" : t.amount >= 0 ? "Income" : "Expense"} className="mod-dialog"
      footer={<>
        <Button variant="ghost" onClick={() => (deleteTransactions([t.id]), onClose())}><Trash2 strokeWidth={1.75} /> Delete</Button>
        <Button variant="primary" onClick={onClose}>Done</Button>
      </>}>
      <div className="dialog-body mod-form">
        <div className="mod-form-grid">
          <label className="db-field"><span className="faint">Date</span><input type="date" className="input" value={t.date} aria-label="Date" onChange={(e) => e.target.value && up({ date: e.target.value })} /></label>
          <label className="db-field"><span className="faint">Amount ({t.currency})</span>
            <MoneyInput value={t.amount} currency={t.currency} ariaLabel="Amount" onCommit={(v) => v !== null && v !== t.amount && up({ amount: v })} />
          </label>
          <label className="db-field"><span className="faint">Payee</span><input className="input" defaultValue={t.payee} aria-label="Payee" onBlur={(e) => e.target.value !== t.payee && up({ payee: e.target.value })} /></label>
          {!isTransfer(t) && (
            <label className="db-field"><span className="faint">Category</span>
              <input className="input" list="mod-categories-edit" defaultValue={t.category} aria-label="Category" onBlur={(e) => e.target.value !== t.category && up({ category: e.target.value.trim() })} />
              <datalist id="mod-categories-edit">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          )}
          <label className="db-field"><span className="faint">Account</span>
            <select className="input" value={t.accountId ?? ""} aria-label="Account" disabled={isTransfer(t)} onChange={(e) => up({ accountId: e.target.value || null, currency: accounts.get(e.target.value)?.currency ?? t.currency })}>
              <option value="">No account</option>
              {[...accounts.values()].filter((a) => !a.deletedAt).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </select>
          </label>
          <label className="db-field"><span className="faint">Project</span>
            <select className="input" value={t.projectId ?? ""} aria-label="Project" onChange={(e) => up({ projectId: e.target.value || null }, "Link project")}>
              <option value="">None</option>
              {[...projects.values()].filter((p) => !p.deletedAt).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="db-field"><span className="faint">Person / organisation</span>
            <select className="input" value={t.personId ?? ""} aria-label="Person" onChange={(e) => up({ personId: e.target.value || null }, "Link person")}>
              <option value="">None</option>
              {[...people.values()].filter((p) => !p.deletedAt).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="mod-check"><input type="checkbox" checked={t.business} onChange={(e) => up({ business: e.target.checked }, "Toggle business")} /> Business transaction</label>
        </div>
        <label className="db-field"><span className="faint">Notes</span><textarea className="goal-text" rows={2} defaultValue={t.notes} aria-label="Notes" onBlur={(e) => e.target.value !== t.notes && up({ notes: e.target.value })} /></label>
        <p className="faint mod-hint">Stored exactly as {formatMoney(t.amount, t.currency)} ({t.amount} minor units).</p>
      </div>
    </Dialog>
  );
}
