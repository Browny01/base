import { createClient, type Session } from "@supabase/supabase-js";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./tauri";
import { TABLES } from "@/domain/types";
import {
  applySyncWorkspace, createBackup, onCommit, readSyncAttachment, readSyncWorkspace,
  storeSyncAttachment, switchWorkspace, useData, type WorkspaceSnapshot,
} from "./store";
import { attachmentIds, mergeWorkspace, same } from "./syncMerge";
import { readLink, writeLink } from "./syncState";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const desktop = isTauri();
const mac = desktop && /Mac/.test(navigator.platform);
const keychain = {
  getItem: (key: string) => invoke<string | null>("cloud_session", { key, operation: { kind: "read" } }),
  setItem: (key: string, value: string) => invoke<void>("cloud_session", { key, operation: { kind: "write", value } }),
  removeItem: (key: string) => invoke<void>("cloud_session", { key, operation: { kind: "remove" } }),
};
const client = url && key ? createClient(url, key, { auth: {
  detectSessionInUrl: false,
  persistSession: mac || !desktop,
  storage: mac ? keychain : window.sessionStorage,
} }) : null;
export const cloudAvailable = Boolean(client);

type Header = { workspace_id: string; name: string; revision: string };
type CloudWorkspace = Header & { snapshot: WorkspaceSnapshot };
type Conflict = { id: string; revision: string; count: number };
export const useCloud = create<{
  session: Session | null;
  ready: boolean;
  busy: boolean;
  linked: boolean;
  blocked: boolean;
  paused: boolean;
  status: string;
  workspaces: Header[];
  conflict: Conflict | null;
}>(() => ({ session: null, ready: !client, busy: false, linked: false, blocked: false, paused: false, status: "", workspaces: [], conflict: null }));

const state = useCloud.getState;
const set = useCloud.setState;
const activeId = () => useData.getState().activeWorkspaceId;
const retry = "Cloud changed during sync. Retrying shortly.";
const fileBucket = "base-files";
const snapshotVersion = 1;

function connection() {
  if (!client) throw new Error("Cloud sync is unavailable in this build.");
  return client;
}

function account() {
  const owner = state().session?.user.id;
  if (!owner) throw new Error("Sign in to sync.");
  return owner;
}

function stillSignedIn(owner: string) {
  if (state().session?.user.id !== owner) throw new Error("The signed-in account changed.");
}

export async function signInWithPassword(email: string, password: string) {
  const { error } = await connection().auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function createPasswordAccount(email: string, password: string) {
  const { data, error } = await connection().auth.signUp({ email, password });
  if (error) throw error;
  return Boolean(data.session);
}

export async function setAccountPassword(password: string) {
  const { error } = await connection().auth.updateUser({ password });
  if (error) throw error;
}

export async function sendCode(email: string) {
  const { error } = await connection().auth.signInWithOtp({ email });
  if (error) throw error;
}

export async function verifyCode(email: string, code: string) {
  const auth = connection().auth;
  let result;
  if (/^\d{6,10}$/.test(code)) {
    result = await auth.verifyOtp({ email, token: code, type: "email" });
  } else {
    let link: URL;
    try { link = new URL(code); }
    catch { throw new Error("Enter the code or copy the full sign-in link from your email."); }
    const token_hash = link.searchParams.get("token");
    const type = link.searchParams.get("type");
    if (link.origin !== new URL(url).origin || link.pathname !== "/auth/v1/verify" ||
        !token_hash || (type !== "signup" && type !== "magiclink" && type !== "email")) {
      throw new Error("Use the sign-in link sent by Base.");
    }
    result = await auth.verifyOtp({ token_hash, type });
    if (!result.error && result.data.user?.email?.toLowerCase() !== email.toLowerCase()) {
      await auth.signOut({ scope: "local" });
      throw new Error("The sign-in link belongs to a different email address.");
    }
  }
  const { error } = result;
  if (error) throw error;
}

export async function signOut() {
  const { error } = await connection().auth.signOut({ scope: "local" });
  if (error) throw error;
}

async function updateLinkStatus(id = activeId()) {
  const link = id ? await readLink(id) : undefined;
  if (id !== activeId()) return;
  const owner = state().session?.user.id;
  set({ linked: Boolean(link && link.owner === owner), blocked: Boolean(link && link.owner !== owner), paused: Boolean(link?.paused) });
}

async function loadHeaders(owner: string) {
  const headers: Header[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await connection().from("base_workspaces")
      .select("workspace_id,name,revision").eq("owner_id", owner).order("workspace_id").range(offset, offset + 99);
    if (error) throw error;
    headers.push(...data);
    if (data.length < 100) break;
  }
  stillSignedIn(owner);
  set({ workspaces: headers });
}

async function getWorkspace(owner: string, id: string): Promise<CloudWorkspace | null> {
  const { data, error } = await connection().from("base_workspaces")
    .select("workspace_id,name,revision,snapshot").eq("owner_id", owner).eq("workspace_id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { formatVersion, ...snapshot } = (data.snapshot ?? {}) as WorkspaceSnapshot & { formatVersion?: number };
  const validId = (value: unknown) => typeof value === "string" && /^[a-z0-9]{21}$/.test(value);
  if (formatVersion !== snapshotVersion || !snapshot.workspace || !validId(id) || snapshot.workspace.id !== id ||
      typeof snapshot.workspace.name !== "string" || snapshot.workspace.archivedAt != null ||
      TABLES.some((table) => !Array.isArray(snapshot[table]) || snapshot[table]!.some((row) =>
        !row || !validId(row.id) || row.workspaceId !== id))) {
    throw new Error("This cloud workspace is invalid or requires a newer version of Base.");
  }
  return { ...data, snapshot };
}

async function saveWorkspace(owner: string, snapshot: WorkspaceSnapshot, previous?: string) {
  const { id, name } = snapshot.workspace;
  const revision = crypto.randomUUID();
  const fields = { name, snapshot: { ...snapshot, formatVersion: snapshotVersion }, revision };
  const table = connection().from("base_workspaces");
  const { error, data } = previous
    ? await table.update(fields).eq("owner_id", owner).eq("workspace_id", id).eq("revision", previous).select("revision")
    : await table.insert({ owner_id: owner, workspace_id: id, ...fields }).select("revision");
  if (error?.code === "23505" || (!error && !data?.length)) throw new Error(retry);
  if (error) throw error;
  return revision;
}

async function fetchFiles(owner: string, ids: Iterable<string>) {
  const bucket = connection().storage.from(fileBucket);
  for (const id of ids) {
    if (await readSyncAttachment(id)) continue;
    stillSignedIn(owner);
    const { data, error } = await bucket.download(owner + "/" + id);
    if (error) throw new Error("A cloud attachment could not be downloaded.", { cause: error });
    await storeSyncAttachment(id, data);
  }
}

async function uploadFiles(owner: string, snapshot: WorkspaceSnapshot, remote?: WorkspaceSnapshot) {
  const bucket = connection().storage.from(fileBucket);
  const known = remote ? attachmentIds(remote) : new Set<string>();
  for (const id of attachmentIds(snapshot)) {
    if (known.has(id)) continue;
    stillSignedIn(owner);
    const file = await readSyncAttachment(id);
    if (!file) throw new Error("This workspace refers to a file missing from this device.");
    // Serve user-controlled files as opaque bytes. Base restores their type from Storage locally.
    const { error } = await bucket.upload(owner + "/" + id, new Blob([file.bytes as BlobPart], { type: file.mime }), { upsert: false });
    if (error && (!("statusCode" in error) || String(error.statusCode) !== "409")) throw error;
  }
}

function equalSnapshots(a: WorkspaceSnapshot, b: WorkspaceSnapshot) {
  return same(a.workspace, b.workspace) && TABLES.every((table) => {
    const left = a[table] ?? [];
    const right = new Map((b[table] ?? []).map((row) => [row.id, row]));
    return left.length === right.size && left.every((row) => same(row, right.get(row.id)));
  });
}

async function run(work: (owner: string) => Promise<void>) {
  if (state().busy || !state().session) return;
  set({ busy: true, status: "Syncing…" });
  try {
    await work(account());
  } catch (error) {
    set({ status: error && typeof error === "object" && "message" in error ? String(error.message) : "Sync failed. Local data is still available." });
  } finally {
    set({ busy: false });
    await updateLinkStatus().catch(() => {});
  }
}

async function sync(owner: string, id: string, enable: boolean, prefer?: "local" | "cloud") {
  const link = await readLink(id);
  if (link && link.owner !== owner) throw new Error("This device linked that workspace to a different account.");
  if ((!link || link.paused) && !enable) return;
  const ours = await readSyncWorkspace(id);
  const listed = state().workspaces.find((workspace) => workspace.workspace_id === id);
  const current = link && listed?.revision === link.revision
    ? { ...listed, snapshot: link.baseline }
    : await getWorkspace(owner, id);
  stillSignedIn(owner);
  if (!current && link?.revision) throw new Error("The linked workspace is unavailable in the cloud.");

  const resolution = state().conflict;
  if (prefer && (!current || resolution?.id !== id || resolution.revision !== current.revision)) {
    set({ conflict: null });
    throw new Error(retry);
  }

  const result = current ? mergeWorkspace(ours.data, current.snapshot, link?.baseline, prefer) : { merged: ours.data, conflicts: 0 };
  if (current && result.conflicts && !prefer) {
    set({ conflict: { id, revision: current.revision, count: result.conflicts }, status: "Sync paused for conflicting changes." });
    return;
  }

  if (prefer && result.conflicts !== resolution?.count) {
    set({ conflict: null });
    throw new Error("Local edits changed the conflict. Sync again to review it.");
  }
  const { merged } = result;
  if (current) {
    const remoteIds = attachmentIds(current.snapshot);
    if (result.conflicts) {
      await fetchFiles(owner, remoteIds);
      const cloud = current.snapshot;
      await createBackup("manual", { ...cloud, workspace: { ...cloud.workspace, name: cloud.workspace.name + " (cloud copy)" } });
    } else {
      await fetchFiles(owner, [...attachmentIds(merged)].filter((id) => remoteIds.has(id)));
    }
  }
  await uploadFiles(owner, merged, current?.snapshot);
  if (!ours.guard()) throw new Error("Workspace changed during sync. Retrying shortly.");
  stillSignedIn(owner);
  if (!equalSnapshots(ours.data, merged)) await applySyncWorkspace(merged, ours);

  // Persist the last observed cloud revision before pushing. If the CAS fails,
  // the next pass can still distinguish local edits from changes made elsewhere.
  if (current) await writeLink(id, { owner, revision: current.revision, baseline: current.snapshot });
  else await writeLink(id, { owner, revision: "", baseline: merged });
  stillSignedIn(owner);
  const revision = current && equalSnapshots(current.snapshot, merged)
    ? current.revision
    : await saveWorkspace(owner, merged, current?.revision);
  await writeLink(id, { owner, revision, baseline: merged });
  if (state().conflict?.id === id) set({ conflict: null });
  const header = { workspace_id: id, name: merged.workspace.name, revision };
  set(({ workspaces }) => ({ status: "Workspace synced.", workspaces: [...workspaces.filter((w) => w.workspace_id !== id), header] }));
}

export function syncCurrent(enable = false, prefer?: "local" | "cloud") {
  const id = activeId();
  if (!id) return;
  return run(async (owner) => {
    await loadHeaders(owner);
    await sync(owner, id, enable, prefer);
  });
}

export function pauseSync() {
  const id = activeId();
  if (!id) return;
  return run(async (owner) => {
    const link = await readLink(id);
    if (!link || link.owner !== owner) return;
    await writeLink(id, { ...link, paused: true });
    if (state().conflict?.id === id) set({ conflict: null });
    set({ status: "Sync paused on this device." });
  });
}

export function refreshCloudWorkspaces() {
  return run(async (owner) => {
    await loadHeaders(owner);
    set({ status: "" });
  });
}

export function downloadWorkspace(id: string) {
  return run(async (owner) => {
    const existing = useData.getState().workspaces.some((workspace) => workspace.id === id);
    if (existing) {
      const link = await readLink(id);
      if (!link || link.owner !== owner) throw new Error("Open the local workspace and enable sync there.");
      await switchWorkspace(id);
      await loadHeaders(owner);
      await sync(owner, id, false);
      return;
    }
    const cloud = await getWorkspace(owner, id);
    if (!cloud) throw new Error("The cloud workspace is unavailable.");
    await fetchFiles(owner, attachmentIds(cloud.snapshot));
    stillSignedIn(owner);
    await applySyncWorkspace(cloud.snapshot);
    await writeLink(id, { owner, revision: cloud.revision, baseline: cloud.snapshot });
    await switchWorkspace(id);
    set({ status: "Workspace downloaded." });
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
function queueSync(delay = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void backgroundSync(), delay);
}

async function backgroundSync() {
  if (!state().session || state().busy || !activeId()) return;
  const id = activeId();
  try {
    await updateLinkStatus(id);
    if (activeId() !== id || !state().linked || state().paused || state().conflict?.id === id) return;
    await syncCurrent();
  } catch (error) {
    set({ status: error instanceof Error ? error.message : "Sync could not start." });
  }
}

let started = false;
export function startCloudSync() {
  if (!client || started) return;
  started = true;
  client.auth.onAuthStateChange((_event, session) => {
    const changed = session?.user.id !== state().session?.user.id;
    set({ session, ready: true });
    if (!changed) return;
    set({ workspaces: [], conflict: null, status: "", linked: false, blocked: false, paused: false });
    setTimeout(() => {
      void updateLinkStatus().catch(() => {});
      if (session) void run(async (owner) => {
        await loadHeaders(owner);
        set({ status: "" });
        queueSync();
      });
    });
  });
  onCommit(() => queueSync());
  useData.subscribe((next, previous) => {
    if (next.activeWorkspaceId !== previous.activeWorkspaceId || next.workspaces !== previous.workspaces) {
      set({ linked: false, blocked: false, paused: false });
      void updateLinkStatus().catch(() => {});
      queueSync();
    }
  });
  window.addEventListener("online", () => queueSync(0));
  window.addEventListener("focus", () => queueSync(0));
  setInterval(() => { if (document.visibilityState === "visible") void backgroundSync(); }, 30000);
}
