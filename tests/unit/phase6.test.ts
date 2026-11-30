import { beforeEach, describe, expect, it } from "vitest";
import { convert, formatMoney, minorDigits, parseMoney, sumIn, toDecimalString } from "@/domain/money";
import {
  accountBalance, budgetStatus, buildFinanceIndex, cashFlow, dueDates, guessColumns, monthlyAmount, netWorthHistory, planTxnImport, spendingByCategory,
} from "@/domain/finance";
import { allocation, bucketIndex, bucketsFor, periodRange, shiftPeriod } from "@/domain/insights";
import { followUpState, initials, lastContactIndex, nextBirthday } from "@/domain/people";
import { prioritiseSkills, skillProgress } from "@/domain/learning";
import { parseCsv } from "@/domain/database";
import { MemoryAdapter } from "@/data/memory";
import {
  addResourceFiles, createAccount, createFollowUpTask, createLearningItem, createOpportunity, createPerson, createProject, createRecurring, createSkill,
  createTask, createTransaction, createTransfer, deleteAccount, deletePerson, ensureInteractionPage, exportWorkspaceJson, financeIndex, getRecord,
  importBackupJson, importTransactions, initData, learningIndex, linkEntities, logInteraction, opportunityToProject, peopleIndex, postRecurring, purge,
  refsOf, restoreFromTrash, reviewSummary, setFinanceSettings, setSkillLevel, startTimer, stepToTask, stopTimer, switchWorkspace, toggleTaskDone, undo,
  unlinkEntities, useData,
} from "@/data/store";
import { today, addDays } from "@/domain/dates";
import type { Account, Transaction } from "@/domain/types";

const FX = { baseCurrency: "USD", rates: { EUR: "1.0842", JPY: "0.0067", GBP: "1.27" } };

describe("money", () => {
  it("parses user input into exact minor units", () => {
    expect(parseMoney("12.34", "USD")).toBe(1234);
    expect(parseMoney("1,234.56", "USD")).toBe(123456);
    expect(parseMoney("1.234,56", "EUR")).toBe(123456);
    expect(parseMoney("1,234", "USD")).toBe(123400);
    expect(parseMoney("12,5", "EUR")).toBe(1250);
    expect(parseMoney("-$8.00", "USD")).toBe(-800);
    expect(parseMoney("(8.00)", "USD")).toBe(-800);
    expect(parseMoney("8-", "USD")).toBe(-800);
    expect(parseMoney("0.105", "USD")).toBe(11); // half away from zero on the extra digit
    expect(parseMoney("1500", "JPY")).toBe(1500);
    expect(parseMoney("abc", "USD")).toBeNull();
    expect(parseMoney("", "USD")).toBeNull();
    // 0.1 + 0.2 style float errors can't happen: big values stay exact.
    expect(parseMoney("90071992547409.91", "USD")).toBe(9007199254740991);
  });

  it("knows minor digits and round-trips decimal strings", () => {
    expect(minorDigits("USD")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("KWD")).toBe(3);
    expect(toDecimalString(-5, "USD")).toBe("-0.05");
    expect(toDecimalString(123456, "USD")).toBe("1234.56");
    expect(toDecimalString(1500, "JPY")).toBe("1500");
    expect(formatMoney(123456, "USD")).toMatch(/1,?234\.56/);
  });

  it("converts through the base currency with one rounding step", () => {
    expect(convert(10000, "EUR", "USD", FX)).toBe(10842);
    expect(convert(10842, "USD", "EUR", FX)).toBe(10000);
    expect(convert(1000, "JPY", "USD", FX)).toBe(670); // ¥1000 → $6.70, minor-digit difference handled
    expect(convert(100, "EUR", "GBP", FX)).toBe(85); // €1.00 → £0.8537… → 85p
    expect(convert(100, "CHF", "USD", FX)).toBeNull();
    const s = sumIn([{ amount: 100, currency: "USD" }, { amount: 100, currency: "EUR" }, { amount: 5, currency: "CHF" }], "USD", FX);
    expect(s.total).toBe(208);
    expect([...s.missing]).toEqual(["CHF"]);
  });
});

const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(36), workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, date: "2026-11-10", amount: 0, currency: "USD",
  accountId: "a", category: "", payee: "", notes: "", business: false, projectId: null, personId: null, recurringId: null, transferId: null, ...p,
});
const acct = (p: Partial<Account>): Account => ({
  id: "a", workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, name: "A", type: "checking", currency: "USD", opening: 0, valuations: [],
  business: false, color: "#000", archivedAt: null, sortKey: 0, ...p,
});

describe("finance domain", () => {
  const txns = [
    tx({ date: "2026-10-01", amount: 500000, category: "Salary" }),
    tx({ date: "2026-10-03", amount: -12050, category: "Groceries" }),
    tx({ date: "2026-11-02", amount: -8000, category: "Groceries" }),
    tx({ date: "2026-11-04", amount: 2000, category: "Groceries" }), // refund
    tx({ date: "2026-11-05", amount: -10000, currency: "EUR", category: "Travel" }),
    tx({ date: "2026-11-06", amount: -30000, category: TRANSFER_CAT(), transferId: "x" }),
  ];
  function TRANSFER_CAT() {
    return "Transfer";
  }

  it("computes balances with opening, cut-off dates and valuations", () => {
    expect(accountBalance(acct({ opening: 1000 }), txns.filter((t) => t.currency === "USD"))).toBe(1000 + 500000 - 12050 - 8000 + 2000 - 30000);
    expect(accountBalance(acct({ opening: 1000 }), txns.filter((t) => t.currency === "USD"), "2026-10-31")).toBe(1000 + 500000 - 12050);
    const house = acct({ type: "property", valuations: [{ date: "2026-01-01", value: 100 }, { date: "2026-11-01", value: 500 }] });
    expect(accountBalance(house, [tx({ date: "2026-11-02", amount: 7 })])).toBe(507);
    expect(accountBalance(house, [], "2026-06-01")).toBe(100);
  });

  it("builds cash flow and category spending, excluding transfers and netting refunds", () => {
    const { flows } = cashFlow(txns, ["2026-10", "2026-11"], FX);
    expect(flows[0]).toEqual({ month: "2026-10", income: 500000, expense: 12050 });
    expect(flows[1]).toEqual({ month: "2026-11", income: 2000, expense: 8000 + 10842 });
    const { rows } = spendingByCategory(txns, "2026-11-01", "2026-11-30", FX);
    expect(rows).toEqual([{ category: "Travel", amount: 10842 }, { category: "Groceries", amount: 6000 }]);
  });

  it("reports budget status per month", () => {
    const [b] = budgetStatus([{ id: "b", workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, category: "Groceries", amount: 5000, currency: "USD" }], txns, "2026-11", FX);
    expect(b!.spent).toBe(6000);
    expect(b!.remaining).toBe(-1000);
    expect(b!.ratio).toBeCloseTo(1.2);
  });

  it("tracks net worth with liabilities", () => {
    const idx = buildFinanceIndex([tx({ accountId: "a", amount: 1000, date: "2026-10-05" }), tx({ accountId: "c", amount: -400, date: "2026-11-05" })]);
    const { points } = netWorthHistory([acct({ id: "a" }), acct({ id: "c", type: "credit" })], idx, ["2026-10", "2026-11"], FX);
    expect(points.map((p) => p.net)).toEqual([1000, 600]);
    expect(points[1]!.liabilities).toBe(400);
  });

  it("normalises recurring amounts and lists due dates", () => {
    expect(monthlyAmount({ amount: -1200, recurrence: { freq: "yearly", interval: 1, from: "due" } })).toBe(-100);
    expect(monthlyAmount({ amount: -1000, recurrence: { freq: "weekly", interval: 1, from: "due" } })).toBe(-4333);
    expect(dueDates({ nextDate: "2026-09-30", recurrence: { freq: "monthly", interval: 1, from: "due" } }, "2026-11-30")).toEqual(["2026-09-30", "2026-10-30", "2026-11-30"]);
  });

  it("plans CSV imports with debit/credit columns and stable fingerprints", () => {
    const table = parseCsv("Date,Description,Debit,Credit\n2026-11-01,Coffee,4.50,\n2026-11-01,Coffee,4.50,\n03/11/2026,Pay,,1000.00\nbad,row,1,\n");
    const cols = guessColumns(table[0]!);
    expect(cols.debit).toBe(2);
    expect(cols.credit).toBe(3);
    const plan = planTxnImport(table.slice(1), cols, "USD");
    expect(plan.txns.map((t) => t.amount)).toEqual([-450, -450, 100000]);
    expect(plan.txns[0]!.importKey).not.toBe(plan.txns[1]!.importKey);
    expect(plan.skipped).toEqual([3]);
  });
});

describe("insights and helpers", () => {
  it("computes period ranges and buckets", () => {
    expect(periodRange("month", "2026-02-14")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodRange("quarter", "2026-11-30")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(shiftPeriod("month", "2026-01-31", 1)).toBe("2026-02-01");
    const months = bucketsFor("year", "2026-06-01");
    expect(months).toHaveLength(12);
    expect(bucketIndex(months, "2026-07-15")).toBe(6);
    expect(bucketsFor("day", "2026-11-30")).toHaveLength(7);
  });

  it("compares tracked time with intended priorities", () => {
    const day = new Date(2026, 10, 30, 9).getTime();
    const entry = (start: number, mins: number, projectId: string | null) => ({ id: String(start), workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, start, end: start + mins * 60_000, note: "", taskId: null, projectId });
    const projects = new Map([["p1", { id: "p1", areaId: "ar" } as never], ["p2", { id: "p2" } as never]]);
    const res = allocation([entry(day, 60, "p1"), entry(day + 3_600_000, 30, "p2"), entry(day + 7_200_000, 30, null)], { from: "2026-11-30", to: "2026-11-30" }, "project", { projects, tasks: new Map(), priorities: { "project:p1": 25, "project:p3": 10 } });
    expect(res.total).toBe(120 * 60_000);
    expect(res.other).toBe(30 * 60_000);
    expect(res.rows.find((r) => r.key === "project:p1")).toMatchObject({ actual: 0.5, intended: 0.25 });
    expect(res.rows.find((r) => r.key === "project:p3")).toMatchObject({ ms: 0, intended: 0.1 });
  });

  it("people and learning helpers", () => {
    expect(initials("Ada Lovelace")).toBe("AL");
    expect(initials("  ")).toBe("?");
    expect(followUpState({ followUpDate: "2026-11-01" }, "2026-11-30", "2026-12-07")).toBe("overdue");
    expect(nextBirthday("1990-02-29", "2026-11-30")).toBe("2027-02-28");
    const idx = lastContactIndex([{ personIds: ["a", "b"], date: "2026-11-01", deletedAt: null }, { personIds: ["a"], date: "2026-11-20", deletedAt: null }] as never);
    expect(idx.get("a")).toBe("2026-11-20");
    expect(skillProgress({ level: 2, targetLevel: 4, history: [], roadmap: [{ id: "1", title: "", done: true, taskId: null }, { id: "2", title: "", done: false, taskId: null }] })).toEqual({ level: 0.5, roadmap: 0.5 });
    const ordered = prioritiseSkills([{ priority: 2, level: 1, targetLevel: 5, sortKey: 1 }, { priority: 1, level: 3, targetLevel: 4, sortKey: 2 }, { priority: 2, level: 4, targetLevel: 5, sortKey: 0 }]);
    expect(ordered.map((s) => s.sortKey)).toEqual([2, 1, 0]);
  });
});

describe("phase 6 store", () => {
  beforeEach(async () => {
    await initData(new MemoryAdapter());
    await setFinanceSettings({ baseCurrency: "USD", rates: {} });
  });

  it("links any two entities through one relationship engine", () => {
    const p = createPerson({ name: "Ada" });
    const proj = createProject({ name: "Engine" });
    linkEntities({ type: "person", id: p.id }, { type: "project", id: proj.id });
    linkEntities({ type: "project", id: proj.id }, { type: "person", id: p.id }); // no duplicate
    expect(refsOf(p.id)).toEqual([{ type: "project", id: proj.id, relationId: expect.any(String) }]);
    expect(refsOf(proj.id).map((r) => r.id)).toEqual([p.id]);
    unlinkEntities(proj.id, p.id);
    expect(refsOf(p.id)).toEqual([]);
  });

  it("keeps meeting history, follow-ups and opportunities per person", () => {
    const org = createPerson({ name: "Acme", kind: "organisation" });
    const p = createPerson({ name: "Grace", orgId: org.id, followUpDate: today() });
    const i = logInteraction({ personIds: [p.id], kind: "meeting", summary: "Kickoff" }, { clearFollowUp: true });
    expect(getRecord("people", p.id)!.followUpDate).toBeNull();
    const idx = peopleIndex();
    expect(idx.lastContact.get(p.id)).toBe(today());
    expect(idx.membersOf.get(org.id)!.map((x) => x.id)).toEqual([p.id]);
    const page = ensureInteractionPage(i.id)!;
    expect(page.title).toMatch(/Meeting with Grace/);
    expect(refsOf(p.id).map((r) => r.id)).toContain(page.id);
    const task = createFollowUpTask(p.id, "Send proposal");
    expect(peopleIndex().tasksOf.get(p.id)!.map((t) => t.id)).toEqual([task.id]);
    const o = createOpportunity({ name: "Website", orgId: org.id, value: 500000 });
    const proj = opportunityToProject(o.id)!;
    expect(getRecord("opportunities", o.id)).toMatchObject({ stage: "won", projectId: proj.id });
    expect(refsOf(proj.id).map((r) => r.id)).toContain(org.id);
    // Deleting the organisation detaches its people; restore brings it back.
    deletePerson(org.id);
    expect(getRecord("people", p.id)!.orgId).toBeNull();
    undo();
    expect(getRecord("people", p.id)!.orgId).toBe(org.id);
  });

  it("turns roadmap steps into practice tasks and counts study time", () => {
    const s = createSkill({ name: "Spanish", roadmap: [{ id: "st", title: "Past tense", done: false, taskId: null }] });
    const t = stepToTask(s.id, "st")!;
    expect(t).toMatchObject({ title: "Practice: Past tense", skillId: s.id });
    expect(stepToTask(s.id, "st")!.id).toBe(t.id); // idempotent
    expect(getRecord("skills", s.id)!.roadmap[0]!.taskId).toBe(t.id);
    const e = startTimer({ skillId: s.id });
    stopTimer(e.start + 30 * 60_000);
    expect(Math.round(learningIndex().minutesOf.get(s.id)!)).toBe(30);
    // A timer on the practice task counts too.
    const e2 = startTimer({ taskId: t.id });
    expect(getRecord("timeEntries", e2.id)!.skillId).toBe(s.id);
    stopTimer(e2.start + 15 * 60_000);
    expect(Math.round(learningIndex().minutesOf.get(s.id)!)).toBe(45);
    setSkillLevel(s.id, 2, "Passed A2");
    expect(getRecord("skills", s.id)!.history).toEqual([expect.objectContaining({ level: 2, note: "Passed A2" })]);
    const book = createLearningItem({ title: "Short Stories", skillIds: [s.id] });
    expect(learningIndex().itemsOf.get(s.id)!.map((i) => i.id)).toEqual([book.id]);
    toggleTaskDone(t.id);
    expect(learningIndex().tasksOf.get(s.id)![0]!.status).toBe("done");
  });

  it("records transfers, recurring payments and imports without duplicates", () => {
    const a = createAccount({ name: "Everyday", opening: 100000 });
    const b = createAccount({ name: "Savings", type: "savings" });
    createTransaction({ accountId: a.id, amount: -2550, category: "Dining" });
    createTransfer(a.id, b.id, 20000);
    const idx = financeIndex();
    expect(accountBalance(getRecord("accounts", a.id)!, idx.byAccount.get(a.id)!)).toBe(100000 - 2550 - 20000);
    expect(accountBalance(getRecord("accounts", b.id)!, idx.byAccount.get(b.id)!)).toBe(20000);
    // Transfers aren't spending.
    expect(cashFlow(idx.all, [today().slice(0, 7)], { baseCurrency: "USD", rates: {} }).flows[0]!.expense).toBe(2550);

    const r = createRecurring({ name: "Music", amount: -1199, accountId: a.id, nextDate: addDays(today(), -40), recurrence: { freq: "monthly", interval: 1, from: "due" } });
    const n = postRecurring([r.id]);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(getRecord("recurring", r.id)!.nextDate > today()).toBe(true);
    expect(postRecurring([r.id])).toBe(0);

    const rows = planTxnImport(parseCsv("Date,Amount,Payee\n2026-11-01,-4.50,Café\n2026-11-02,-9.99,Store\n").slice(1), { date: 0, amount: 1, debit: null, credit: null, payee: 2, category: null, notes: null }, "USD").txns;
    expect(importTransactions(rows, a.id, "USD")).toEqual({ added: 2, duplicates: 0 });
    expect(importTransactions(rows, a.id, "USD")).toEqual({ added: 0, duplicates: 2 });
  });

  it("deletes an account with its transactions and restores both", () => {
    const a = createAccount({ name: "Card", type: "credit" });
    createTransaction({ accountId: a.id, amount: -500 });
    deleteAccount(a.id);
    expect(financeIndex().all).toHaveLength(0);
    restoreFromTrash("accounts", a.id);
    expect(financeIndex().all).toHaveLength(1);
    deleteAccount(a.id);
    purge([{ table: "accounts", id: a.id }]);
    expect(useData.getState().tables.transactions.size).toBe(0);
  });

  it("stores identical files once", async () => {
    const f1 = new File([new Uint8Array([1, 2, 3])], "a.pdf", { type: "application/pdf" });
    const f2 = new File([new Uint8Array([1, 2, 3])], "copy.pdf", { type: "application/pdf" });
    const first = await addResourceFiles([f1]);
    const second = await addResourceFiles([f2]);
    expect(first.added).toHaveLength(1);
    expect(second.added).toHaveLength(0);
    expect(second.existing[0]!.id).toBe(first.added[0]!.id);
    expect(first.added[0]!.attachmentId).toMatch(/^[0-9a-f]{64}$/);
  });

  it("adds learning, money and people to reviews", () => {
    const p = createPerson({ name: "Lin" });
    logInteraction({ personIds: [p.id], kind: "call", summary: "Catch up" });
    createTransaction({ amount: -1000, category: "Dining" });
    const s = reviewSummary(addDays(today(), -6), today());
    expect(s.people).toEqual({ interactions: 1, names: ["Lin"] });
    expect(s.money?.spending).toBe(1000);
  });

  it("remaps every Phase 6 reference on backup import", async () => {
    const org = createPerson({ name: "Org", kind: "organisation" });
    const person = createPerson({ name: "P", orgId: org.id });
    const proj = createProject({ name: "Proj" });
    const skill = createSkill({ name: "S", projectIds: [proj.id], roadmap: [{ id: "x", title: "Step", done: false, taskId: null }] });
    const task = stepToTask(skill.id, "x")!;
    const item = createLearningItem({ title: "Book", skillIds: [skill.id] });
    const acc = createAccount({ name: "A" });
    createTransaction({ accountId: acc.id, amount: -100, projectId: proj.id, personId: person.id });
    logInteraction({ personIds: [person.id, org.id] });
    linkEntities({ type: "skill", id: skill.id }, { type: "person", id: person.id });
    createTask({ title: "With P", assigneeId: person.id });
    const [ws] = await importBackupJson(await exportWorkspaceJson(), "copy");
    await switchWorkspace(ws!.id);
    const t = useData.getState().tables;
    const p2 = [...t.people.values()].find((x) => x.name === "P")!;
    const o2 = [...t.people.values()].find((x) => x.name === "Org")!;
    const s2 = [...t.skills.values()][0]!;
    const proj2 = [...t.projects.values()][0]!;
    expect(p2.id).not.toBe(person.id);
    expect(p2.orgId).toBe(o2.id);
    expect(s2.projectIds).toEqual([proj2.id]);
    expect(t.tasks.get(s2.roadmap[0]!.taskId!)?.title).toBe(task.title);
    expect([...t.learningItems.values()][0]!.skillIds).toEqual([s2.id]);
    expect([...t.interactions.values()][0]!.personIds.sort()).toEqual([p2.id, o2.id].sort());
    const tx2 = [...t.transactions.values()][0]!;
    expect(tx2.accountId).toBe([...t.accounts.values()][0]!.id);
    expect([tx2.projectId, tx2.personId]).toEqual([proj2.id, p2.id]);
    expect([...t.tasks.values()].find((x) => x.title === "With P")!.assigneeId).toBe(p2.id);
    expect(refsOf(s2.id).map((r) => r.id)).toEqual([p2.id]);
    void item;
  });
});
