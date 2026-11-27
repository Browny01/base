import { useMemo } from "react";
import { collectionIndex, dbResolver, useData } from "@/data/store";
import { runQuery, type QueryResult, type Resolver } from "@/domain/database";
import type { Collection, DbRecord, ViewDef } from "@/domain/types";

/** Bumps whenever anything a database view could display changes. */
export function useDbVersion(): string {
  return useData((s) => `${s.versions.collections}:${s.versions.dbRecords}:${s.versions.tasks}:${s.versions.pages}:${s.versions.projects}`);
}

export function useCollection(id: string | null | undefined): Collection | undefined {
  return useData((s) => (id ? s.tables.collections.get(id) : undefined));
}

export function useResolver(): Resolver {
  const v = useDbVersion();
  return useMemo(() => dbResolver(), [v]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useRecords(collectionId: string): DbRecord[] {
  const v = useData((s) => `${s.versions.dbRecords}:${s.versions.collections}`);
  return useMemo(() => collectionIndex().get(collectionId) ?? [], [collectionId, v]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Filtered, sorted and grouped rows for a view, recomputed only when inputs change. */
export function useQuery(c: Collection, view: ViewDef, search = ""): QueryResult & { total: number; res: Resolver } {
  const records = useRecords(c.id);
  const res = useResolver();
  return useMemo(() => ({ ...runQuery(c, view, records, res, { search }), total: records.length, res }), [c, view, records, res, search]);
}
