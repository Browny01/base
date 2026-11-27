import { expect, it } from "vitest";
import { MemoryAdapter } from "@/data/memory";
import { initData, generateTestDatabase, collectionIndex, dbResolver, useData } from "@/data/store";
import { runQuery } from "@/domain/database";

/** Query pipeline over 100k records. Budgets are loose (CI noise); typical numbers are in docs/PERFORMANCE.md. */
it("filters, searches, sorts and groups 100k records within budget", async () => {
  await initData(new MemoryAdapter());
  await generateTestDatabase(100_000);
  const c = [...useData.getState().tables.collections.values()].find((x) => x.name.startsWith("[test]"))!;
  const view = c.views[0]!;
  const prop = (n: string) => c.properties.find((p) => p.name === n)!;
  const time = <T,>(label: string, fn: () => T) => {
    const t = performance.now();
    const out = fn();
    const ms = performance.now() - t;
    console.log(`[perf] ${label}: ${ms.toFixed(0)} ms`);
    return { out, ms };
  };
  const recs = time("index 100k records", () => collectionIndex().get(c.id)!);
  expect(recs.out).toHaveLength(100_000);
  const res = dbResolver();
  const search = time("search", () => runQuery(c, view, recs.out, res, { search: "order 009999" }));
  expect(search.out.rows).toHaveLength(1);
  const filter = time("filter: stage is + paid", () => runQuery(c, { ...view, filters: [{ id: "f", propId: prop("Paid").id, op: "checked" }, { id: "g", propId: prop("Stage").id, op: "is", value: prop("Stage").options![0]!.id }] }, recs.out, res));
  expect(filter.out.rows.length).toBeGreaterThan(0);
  const sort = time("sort by formula", () => runQuery(c, { ...view, sorts: [{ propId: prop("Total").id, dir: "desc" }] }, recs.out, res));
  const group = time("group by status", () => runQuery(c, { ...view, groupBy: prop("Stage").id }, recs.out, res));
  expect(group.out.groups).toHaveLength(3);
  expect(recs.ms).toBeLessThan(300);
  expect(search.ms).toBeLessThan(1000);
  expect(filter.ms).toBeLessThan(500);
  expect(sort.ms).toBeLessThan(1500);
  expect(group.ms).toBeLessThan(500);
}, 60_000);
