import { TABLES, type DocNode, type RecordValues } from "@/domain/types";
import type { WorkspaceSnapshot } from "./store";

type Row = { id: string };

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }) ?? "";
}

export function same(a: unknown, b: unknown): boolean {
  return a === b || canonical(a) === canonical(b);
}

export function byId<T extends Row>(rows: readonly T[] = []) {
  return new Map(rows.map((row) => [row.id, row]));
}

export function mergeWorkspace(
  local: WorkspaceSnapshot,
  cloud: WorkspaceSnapshot,
  base?: WorkspaceSnapshot,
  prefer?: "local" | "cloud",
) {
  let conflicts = 0;
  function choose<T>(here: T, there: T, before: T, known: boolean): T {
    if (same(here, there)) return here;
    if (known && same(here, before)) return there;
    if (known && same(there, before)) return here;
    conflicts += 1;
    return prefer === "cloud" ? there : here;
  }

  const merged: WorkspaceSnapshot = {
    workspace: choose(local.workspace, cloud.workspace, base?.workspace, Boolean(base))!,
  };
  for (const table of TABLES) {
    const here = byId<Row>(local[table]);
    const there = byId<Row>(cloud[table]);
    const before = byId<Row>(base?.[table]);
    const rows: Row[] = [];
    for (const id of [...new Set([...here.keys(), ...there.keys()])].sort()) {
      const row = choose(here.get(id), there.get(id), before.get(id), Boolean(base));
      if (row) rows.push(row);
    }
    (merged as Record<string, unknown>)[table] = rows;
  }
  return { merged, conflicts };
}

export function attachmentIds(snapshot: WorkspaceSnapshot): Set<string> {
  const ids = new Set<string>();
  const hash = /^[a-f0-9]{64}$/;
  for (const resource of snapshot.resources ?? []) {
    if (resource.attachmentId && hash.test(resource.attachmentId)) ids.add(resource.attachmentId);
  }
  const addDoc = (doc: DocNode | null | undefined) => {
    for (const match of JSON.stringify(doc ?? {}).matchAll(/"attachment:([a-f0-9]{64})"/g)) {
      ids.add(match[1]!);
    }
  };
  const addFiles = (values: RecordValues) => {
    for (const value of Object.values(values)) {
      if (!Array.isArray(value)) continue;
      for (const file of value) {
        if (file && typeof file.id === "string" && typeof file.name === "string" &&
            typeof file.size === "number" && hash.test(file.id)) ids.add(file.id);
      }
    }
  };
  for (const page of snapshot.pages ?? []) addDoc(page.doc);
  for (const block of snapshot.syncedBlocks ?? []) addDoc(block.doc);
  for (const row of snapshot.dbRecords ?? []) addFiles(row.values);
  for (const collection of snapshot.collections ?? []) {
    for (const template of collection.templates) {
      addDoc(template.doc);
      addFiles(template.values);
    }
  }
  return ids;
}
