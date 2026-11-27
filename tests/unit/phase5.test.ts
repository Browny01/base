import { beforeEach, describe, expect, it } from "vitest";
import { compile, evaluate, FormulaError, parseFormula, type FValue } from "@/domain/formula";
import {
  aggregateValues, convertValue, createResolver, exportCsv, inferType, matchRule, newProperty, newView, parseCsv, parseInput, planCsvImport,
  runQuery, toCsv, type DbContext,
} from "@/domain/database";
import { MemoryAdapter } from "@/data/memory";
import {
  addProperty, collectionIndex, createCollection, createRecord, createTask, dbResolver, deleteProperty, deleteRecords, duplicateRecords,
  exportWorkspaceJson, getRecord, importBackupJson, importCsv, initData, restoreFromTrash, saveRecordAsTemplate, setRecordValue, setRecordValues,
  switchWorkspace, undo, updateProperty, useData, ensureRecordPage, purge, deleteCollection,
} from "@/data/store";
import type { Collection, DbRecord, PropertyDef } from "@/domain/types";

const ev = (src: string, props: Record<string, FValue> = {}, now = new Date(2026, 10, 27, 9, 30)) =>
  evaluate(parseFormula(src), { prop: (n) => {
    if (!(n in props)) throw new FormulaError(`No property named "${n}"`);
    return props[n]!;
  }, now: () => now });

describe("formula engine", () => {
  it("does arithmetic with precedence, power and unary minus", () => {
    expect(ev("1 + 2 * 3")).toBe(7);
    expect(ev("(1 + 2) * 3")).toBe(9);
    expect(ev("2 ^ 3 ^ 2")).toBe(512);
    expect(ev("-2 ^ 2")).toBe(-4);
    expect(ev("10 % 4")).toBe(2);
    expect(ev("1 / 0")).toBeNull();
  });

  it("reads properties, compares and branches lazily", () => {
    expect(ev('prop("Price") * prop("Qty")', { Price: 2.5, Qty: 4 })).toBe(10);
    expect(ev('if(prop("Done"), "yes", "no")', { Done: true })).toBe("yes");
    // The untaken branch isn't evaluated, so a missing property there doesn't error.
    expect(ev('if(true, 1, prop("Missing"))')).toBe(1);
    expect(ev('ifs(prop("N") > 10, "big", prop("N") > 5, "mid", "small")', { N: 7 })).toBe("mid");
    expect(ev('"a" + 1')).toBe("a1");
    expect(ev("1 == 1 && !(2 < 1) || false")).toBe(true);
    expect(ev('empty(prop("T"))', { T: "" })).toBe(true);
  });

  it("handles text, lists and numbers", () => {
    expect(ev('upper(concat("a", "b"))')).toBe("AB");
    expect(ev('replace("a-b-c", "-", "+")')).toBe("a+b+c");
    expect(ev('contains(prop("Tags"), "work")', { Tags: ["Home", "Work"] })).toBe(true);
    expect(ev('join(sort(prop("L")), "|")', { L: ["b", "a"] })).toBe("a|b");
    expect(ev("round(3.14159, 2)")).toBe(3.14);
    expect(ev("sum(1, 2, 3)")).toBe(6);
    expect(ev('mean(prop("L"))', { L: [2, 4] })).toBe(3);
    expect(ev('length("hello")')).toBe(5);
  });

  it("does calendar-correct date maths", () => {
    const d = ev('dateAdd(date("2026-01-31"), 1, "months")') as Date;
    expect(d.getMonth()).toBe(2); // JS rolls Feb 31 to Mar 3; documented behaviour
    expect(ev('dateBetween(date("2026-03-30"), date("2026-03-27"), "days")')).toBe(3); // across a DST change
    expect(ev('formatDate(date("2026-05-04"), "MMM DD, YYYY")')).toBe("May 04, 2026");
    expect(ev('dateBetween(today(), date("2026-11-20"), "days")')).toBe(7);
    expect(ev('year(prop("D"))', { D: new Date(2025, 0, 1) })).toBe(2025);
    expect(ev('prop("D") - date("2026-11-20")', { D: new Date(2026, 10, 27) })).toBe(7);
  });

  it("rejects anything outside the language", () => {
    for (const bad of ["alert(1)", "constructor", 'prop("x").y', "a = 1", "this", "`x`", "1 +", "if(1,2)", '"open'])
      expect(compile(bad)).toBeInstanceOf(FormulaError);
    // Deep nesting and runaway lists are bounded.
    expect(compile("(".repeat(300) + "1" + ")".repeat(300))).toBeInstanceOf(FormulaError);
    expect(() => ev(`sum(${Array(30000).fill("1").join(",")})`)).toThrow(/too long|too many/);
  });
});

// ---- Domain: values, filters, aggregation, CSV ----------------------------------

function fixture() {
  const title = newProperty("title", "Name");
  const price = newProperty("currency", "Price", { currency: "USD", decimals: 2 });
  const qty = newProperty("number", "Qty");
  const status = newProperty("status", "Status");
  const tags = newProperty("multiSelect", "Tags", { options: [{ id: "t1", name: "red", color: "#f00" }, { id: "t2", name: "blue", color: "#00f" }] });
  const due = newProperty("date", "Due");
  const done = newProperty("checkbox", "Done");
  const total = newProperty("formula", "Total", { formula: 'prop("Price") * prop("Qty")' });
  const loop = newProperty("formula", "Loop", { formula: 'prop("Loop") + 1' });
  const c = { id: "c", name: "Orders", properties: [title, price, qty, status, tags, due, done, total, loop], views: [], templates: [], layout: { order: [], hidden: [] } } as unknown as Collection;
  const rec = (id: string, values: Record<string, unknown>, sortKey = 0): DbRecord => ({ id, workspaceId: "w", createdAt: 0, updatedAt: 0, deletedAt: null, collectionId: "c", values, pageId: null, sortKey });
  const rows = [
    rec("a", { [title.id]: "Apples", [price.id]: 250, [qty.id]: 4, [status.id]: status.options![2]!.id, [tags.id]: ["t1"], [due.id]: "2026-11-20", [done.id]: true }, 1),
    rec("b", { [title.id]: "bananas", [price.id]: 99, [qty.id]: 10, [status.id]: status.options![0]!.id, [tags.id]: ["t1", "t2"], [due.id]: "2026-12-05" }, 2),
    rec("c2", { [title.id]: "Cherries", [qty.id]: 1 }, 3),
  ];
  const ctx: DbContext = { collections: new Map([["c", c]]), records: new Map(rows.map((r) => [r.id, r])), builtin: () => undefined, now: new Date(2026, 10, 27) };
  return { c, rows, ctx, res: createResolver(ctx), p: { title, price, qty, status, tags, due, done, total, loop } };
}

describe("database values and queries", () => {
  it("computes formulas over typed values and reports cycles", () => {
    const { rows, res, p } = fixture();
    expect(res.value(rows[0]!, p.total)).toBe(10); // $2.50 × 4, currency read in major units
    expect(res.text(rows[1]!, p.total)).toBe("9.90"); // float noise (0.99 × 10) is rounded for display
    expect(res.error(rows[0]!, p.loop)).toMatch(/itself/);
  });

  it("filters by type-aware rules", () => {
    const { rows, res, p } = fixture();
    const m = (op: string, propId: string, value?: unknown) => rows.filter((r) => matchRule({ id: "f", propId, op: op as never, value }, Object.values(p).find((x) => x.id === propId)!, res, r, "2026-11-27")).map((r) => r.id);
    expect(m("contains", p.title.id, "an")).toEqual(["b"]);
    expect(m("gt", p.price.id, 1)).toEqual(["a"]); // $1 compared in major units
    expect(m("hasAll", p.tags.id, ["t1", "t2"])).toEqual(["b"]);
    expect(m("hasNone", p.tags.id, ["t2"])).toEqual(["a", "c2"]);
    expect(m("isEmpty", p.due.id)).toEqual(["c2"]);
    expect(m("pastDays", p.due.id, 7)).toEqual(["a"]);
    expect(m("checked", p.done.id)).toEqual(["a"]);
    expect(m("gte", p.total.id, 9.9)).toEqual(["a", "b"]);
  });

  it("sorts with empties last in both directions and groups multi-values into several groups", () => {
    const { c, rows, res, p } = fixture();
    const view = { ...newView("table", c), sorts: [{ propId: p.price.id, dir: "desc" as const }] };
    expect(runQuery(c, view, rows, res).rows.map((r) => r.id)).toEqual(["a", "b", "c2"]);
    expect(runQuery(c, { ...view, sorts: [{ propId: p.price.id, dir: "asc" }] }, rows, res).rows.map((r) => r.id)).toEqual(["b", "a", "c2"]);
    expect(runQuery(c, { ...view, sorts: [{ propId: p.title.id, dir: "asc" }] }, rows, res).rows.map((r) => r.id)).toEqual(["a", "b", "c2"]); // case-insensitive
    const grouped = runQuery(c, { ...view, sorts: [], groupBy: p.tags.id }, rows, res).groups!;
    expect(grouped.map((g) => [g.label, g.rows.length])).toEqual([["No tags", 1], ["red", 2], ["blue", 1]]);
    expect(runQuery(c, view, rows, res, { search: "cher" }).rows.map((r) => r.id)).toEqual(["c2"]);
  });

  it("aggregates", () => {
    expect(aggregateValues("sum", [1, 2, null, 3])).toBe(6);
    expect(aggregateValues("median", [5, 1, 3, 2])).toBe(2.5);
    expect(aggregateValues("percentChecked", [true, false, true, false])).toBe(0.5);
    expect(aggregateValues("countUnique", [["a", "b"], ["a"], null])).toBe(2);
    expect(aggregateValues("empty", [null, "", "x"])).toBe(2);
  });

  it("parses input per type and converts between types", () => {
    const { p, ctx } = fixture();
    expect(parseInput(p.price, "$1,234.5")!.value).toBe(123450);
    expect(parseInput(p.due, "3/14/2026")!.value).toBe("2026-03-14");
    expect(parseInput(p.due, "25/12/2026")!.value).toBe("2026-12-25");
    const sel = parseInput(newProperty("select", "S"), "New option")!;
    expect(sel.options).toHaveLength(1);
    expect(sel.value).toBe(sel.options![0]!.id);
    const text = newProperty("text", "T");
    expect(convertValue(p.tags, text, ["t1", "t2"], ctx).value).toBe("red;blue");
    expect(convertValue(p.price, p.qty, 250, ctx).value).toBe(2.5);
    expect(convertValue(text, p.qty, "12 items", ctx).value).toBe(null);
  });

  it("round-trips CSV, including quotes, newlines and formula-injection guards", () => {
    const csv = toCsv(["Name", "Note"], [["A, Inc.", 'Said "hi"\nthen left'], ["=cmd|' /C calc'!A0", "-5"]]);
    const back = parseCsv(csv);
    expect(back[1]).toEqual(["A, Inc.", 'Said "hi"\nthen left']);
    expect(back[2]![0]).toBe("'=cmd|' /C calc'!A0");
    expect(back[2]![1]).toBe("-5"); // negative numbers stay numbers
    expect(parseCsv("a;b\n1;2")[1]).toEqual(["1", "2"]);
    expect(inferType(["1", "2.5", "-3"])).toBe("number");
    expect(inferType(["2026-01-01", "2026-02-03"])).toBe("date");
    expect(inferType(["yes", "no", "yes"])).toBe("checkbox");
    expect(inferType(["a@b.co", "c@d.org"])).toBe("email");
    expect(inferType(["Open", "Closed", "Open", "Open", "Closed", "Open"])).toBe("select");
    const plan = planCsvImport(parseCsv("Title,Amount,Stage\nOne,$10.50,Lead\nTwo,$3,Won\nThree,$0,Lead\n"));
    expect(plan.properties.map((x) => x.type)).toEqual(["title", "currency", "select"]);
    expect(plan.rows[0]![plan.properties[1]!.id]).toBe(1050);
  });

  it("exports a view as CSV with plain, re-importable values", () => {
    const { c, rows, res } = fixture();
    const csv = exportCsv(c, rows, res, c.properties.slice(0, 4));
    expect(csv.split("\r\n")[1]).toBe("Apples,2.50,4,Done");
  });
});

// ---- Store: relations, rollups, templates, undo, import --------------------------

describe("database store", () => {
  beforeEach(async () => {
    await initData(new MemoryAdapter());
  });

  const make = () => {
    const companies = createCollection({ name: "Companies" });
    const people = createCollection({ name: "People" });
    const rel = addProperty(people.id, newProperty("relation", "Company", { relation: { target: companies.id, reversePropId: null } }));
    const t = (id: string) => getRecord("collections", id)!;
    return { companies, people, rel, t };
  };
  const titleOf = (c: Collection) => c.properties.find((p) => p.type === "title")!;

  it("keeps two-way relations in sync, including undo", () => {
    const { companies, people, rel, t } = make();
    const reverse = t(companies.id).properties.find((p) => p.id === rel.relation!.reversePropId)!;
    expect(reverse.relation!.target).toBe(people.id);
    const acme = createRecord(companies.id, { [titleOf(companies).id]: "Acme" });
    const ann = createRecord(people.id, { [titleOf(people).id]: "Ann" });
    const bob = createRecord(people.id, { [titleOf(people).id]: "Bob", [rel.id]: [acme.id] });
    setRecordValue(ann.id, rel.id, [acme.id]);
    expect(getRecord("dbRecords", acme.id)!.values[reverse.id]).toEqual([bob.id, ann.id]);
    setRecordValue(bob.id, rel.id, []);
    expect(getRecord("dbRecords", acme.id)!.values[reverse.id]).toEqual([ann.id]);
    undo();
    expect(getRecord("dbRecords", acme.id)!.values[reverse.id]).toEqual([bob.id, ann.id]);
    // Editing from the other side updates this side.
    setRecordValue(acme.id, reverse.id, [ann.id]);
    expect(getRecord("dbRecords", bob.id)!.values[rel.id] ?? []).toEqual([]);
  });

  it("rolls up related values and ignores deleted records", () => {
    const { companies, people, rel, t } = make();
    const age = addProperty(people.id, newProperty("number", "Age"));
    const reverseId = t(companies.id).properties.find((p) => p.type === "relation")!.id;
    const avg = addProperty(companies.id, newProperty("rollup", "Avg age", { rollup: { relationPropId: reverseId, targetPropId: age.id, fn: "average" } }));
    const count = addProperty(companies.id, newProperty("rollup", "Staff", { rollup: { relationPropId: reverseId, targetPropId: null, fn: "count" } }));
    const acme = createRecord(companies.id, {});
    const a = createRecord(people.id, { [rel.id]: [acme.id], [age.id]: 30 });
    createRecord(people.id, { [rel.id]: [acme.id], [age.id]: 40 });
    const res = () => dbResolver();
    const cc = () => t(companies.id);
    expect(res().value(getRecord("dbRecords", acme.id)!, cc().properties.find((p) => p.id === avg.id)!)).toBe(35);
    deleteRecords([a.id]);
    expect(res().value(getRecord("dbRecords", acme.id)!, cc().properties.find((p) => p.id === count.id)!)).toBe(1);
    restoreFromTrash("dbRecords", a.id);
    expect(res().value(getRecord("dbRecords", acme.id)!, cc().properties.find((p) => p.id === count.id)!)).toBe(2);
  });

  it("relates to built-in tasks and rolls up completion", () => {
    const proj = createCollection({ name: "Launches" });
    const rel = addProperty(proj.id, newProperty("relation", "Tasks", { relation: { target: "tasks", reversePropId: null } }));
    const pct = addProperty(proj.id, newProperty("rollup", "Done", { rollup: { relationPropId: rel.id, targetPropId: "done", fn: "percentChecked" } }));
    const t1 = createTask({ title: "Write copy" });
    const t2 = createTask({ title: "Ship", status: "done" });
    const r = createRecord(proj.id, { [rel.id]: [t1.id, t2.id] });
    const c = getRecord("collections", proj.id)!;
    expect(dbResolver().value(getRecord("dbRecords", r.id)!, c.properties.find((p) => p.id === pct.id)!)).toBe(0.5);
    expect(dbResolver().text(getRecord("dbRecords", r.id)!, c.properties.find((p) => p.id === rel.id)!)).toBe("Write copy, Ship");
  });

  it("converts values when a property changes type, in one undo step", () => {
    const c = createCollection({ name: "Notes" });
    const p = addProperty(c.id, newProperty("text", "Stage"));
    const r1 = createRecord(c.id, { [p.id]: "Lead" });
    const r2 = createRecord(c.id, { [p.id]: "Won" });
    updateProperty(c.id, p.id, { type: "select" });
    const sel = getRecord("collections", c.id)!.properties.find((x) => x.id === p.id)! as PropertyDef;
    expect(sel.options!.map((o) => o.name).sort()).toEqual(["Lead", "Won"]);
    expect(sel.options!.find((o) => o.id === getRecord("dbRecords", r1.id)!.values[p.id])!.name).toBe("Lead");
    undo();
    expect(getRecord("dbRecords", r2.id)!.values[p.id]).toBe("Won");
    expect(getRecord("collections", c.id)!.properties.find((x) => x.id === p.id)!.type).toBe("text");
  });

  it("deleting a two-way relation keeps the other side as one-way and strips views", () => {
    const { companies, people, rel, t } = make();
    updateProperty(people.id, rel.id, {});
    const view = t(people.id).views[0]!;
    expect(view.visible).toContain(rel.id);
    deleteProperty(people.id, rel.id);
    expect(t(people.id).views[0]!.visible).not.toContain(rel.id);
    const other = t(companies.id).properties.find((p) => p.type === "relation")!;
    expect(other.relation!.reversePropId).toBeNull();
  });

  it("bulk-edits, duplicates, and applies templates", () => {
    const c = createCollection({ name: "Tasks DB" });
    const flag = addProperty(c.id, newProperty("checkbox", "Flag"));
    const ids = [createRecord(c.id).id, createRecord(c.id).id, createRecord(c.id).id];
    setRecordValues(ids, flag.id, true);
    expect(ids.every((id) => getRecord("dbRecords", id)!.values[flag.id] === true)).toBe(true);
    undo();
    expect(ids.every((id) => getRecord("dbRecords", id)!.values[flag.id] === undefined)).toBe(true);
    const tp = titleOf(getRecord("collections", c.id)!);
    setRecordValue(ids[0]!, tp.id, "Weekly report");
    setRecordValue(ids[0]!, flag.id, true);
    const page = ensureRecordPage(ids[0]!)!;
    expect(page.recordId).toBe(ids[0]);
    expect(page.title).toBe("Weekly report");
    setRecordValue(ids[0]!, tp.id, "Weekly report v2");
    expect(getRecord("pages", page.id)!.title).toBe("Weekly report v2"); // title stays in sync
    const [copy] = duplicateRecords([ids[0]!]);
    expect(copy!.values[tp.id]).toBe("Weekly report v2 (copy)");
    saveRecordAsTemplate(ids[0]!, "Report");
    const tpl = getRecord("collections", c.id)!.templates[0]!;
    const fromTpl = createRecord(c.id, {}, { templateId: tpl.id });
    expect(fromTpl.values[flag.id]).toBe(true);
    expect(fromTpl.pageId).toBeTruthy();
  });

  it("imports CSV into a new collection as one undoable step, and into an existing one by column name", () => {
    const { collection, count } = importCsv("Name,Price,Paid\nCoffee,4.50,yes\nLunch,12,no\n", { name: "Spend" });
    expect(count).toBe(2);
    const c = getRecord("collections", collection.id)!;
    expect(c.properties.map((p) => p.type)).toEqual(["title", "number", "checkbox"]);
    importCsv("Name,Paid,Note\nDinner,yes,with Sam\n", { collectionId: c.id });
    const c2 = getRecord("collections", c.id)!;
    expect(c2.properties.map((p) => p.name)).toEqual(["Name", "Price", "Paid", "Note"]);
    expect(collectionIndex().get(c.id)).toHaveLength(3);
    undo();
    expect(collectionIndex().get(c.id)).toHaveLength(2);
  });

  it("moves a database to the trash with its records and purges both", () => {
    const c = createCollection({ name: "Temp" });
    const r = createRecord(c.id);
    ensureRecordPage(r.id);
    deleteCollection(c.id);
    expect(dbResolver().ctx.collections.has(c.id)).toBe(false);
    purge([{ table: "collections", id: c.id }]);
    expect(getRecord("collections", c.id)).toBeUndefined();
    expect(getRecord("dbRecords", r.id)).toBeUndefined();
    expect([...useData.getState().tables.pages.values()].some((p) => p.recordId === r.id)).toBe(false);
  });

  it("export → import remaps record ids inside relation values and collection targets", async () => {
    const { companies, people, rel } = make();
    const acme = createRecord(companies.id, { [titleOf(companies).id]: "Acme" });
    createRecord(people.id, { [titleOf(people).id]: "Ann", [rel.id]: [acme.id] });
    const json = await exportWorkspaceJson();
    const [ws] = await importBackupJson(json);
    await switchWorkspace(ws!.id);
    const { tables } = useData.getState();
    const cols = [...tables.collections.values()];
    const newCompanies = cols.find((c) => c.name === "Companies")!;
    const newPeople = cols.find((c) => c.name === "People")!;
    expect(newCompanies.id).not.toBe(companies.id);
    const prop = newPeople.properties.find((p) => p.type === "relation")!;
    expect(prop.relation!.target).toBe(newCompanies.id);
    const ann = [...tables.dbRecords.values()].find((r) => r.collectionId === newPeople.id)!;
    const link = (ann.values[prop.id] as string[])[0]!;
    expect(tables.dbRecords.get(link)!.collectionId).toBe(newCompanies.id);
    expect(dbResolver().text(ann, prop)).toBe("Acme");
  });
});
