import { create } from "zustand";
import type { ApiStatus, BoardState } from "@/domain/agents";
import { isTauri } from "./tauri";

/**
 * The only path between the UI and the agent board, which lives in Rust
 * (src-tauri/src/agents, its own SQLite file; DECISIONS D-059). Views call
 * these functions; they never invoke commands directly. The browser build has
 * no board (agents can't reach a web page), so `available` is false there.
 */

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(cmd, args);
}

interface AgentsStore {
  available: boolean;
  board: BoardState | null;
  error: string | null;
}

export const useAgents = create<AgentsStore>(() => ({ available: isTauri(), board: null, error: null }));

let inflight: Promise<void> | null = null;
let again = false;

/** Reloads the board; overlapping calls collapse into one follow-up read. */
export function refreshBoard(): Promise<void> {
  if (!useAgents.getState().available) return Promise.resolve();
  if (inflight) {
    again = true;
    return inflight;
  }
  inflight = invoke<BoardState>("agents_board")
    .then((board) => useAgents.setState({ board, error: null }))
    .catch((e) => useAgents.setState({ error: String(e) }))
    .finally(() => {
      inflight = null;
      if (again) {
        again = false;
        void refreshBoard();
      }
    });
  return inflight;
}

let subscribers = 0;
let unlisten: (() => void) | null = null;

/** Keeps the board live while at least one view is mounted. Returns the unsubscribe. */
export function subscribeBoard(): () => void {
  if (!useAgents.getState().available) return () => {};
  subscribers += 1;
  if (subscribers === 1) {
    void refreshBoard();
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("base://agents", () => void refreshBoard()).then((u) => {
        if (subscribers === 0) u();
        else unlisten = u;
      }),
    );
  }
  return () => {
    subscribers -= 1;
    if (subscribers === 0) {
      unlisten?.();
      unlisten = null;
    }
  };
}

const run = async (cmd: string, args?: Record<string, unknown>) => {
  await invoke<void>(cmd, args);
  await refreshBoard();
};

export const addTask = (message: string, repo?: string | null) => run("agents_add", { kind: "task", message, repo: repo || null });
export const addNote = (message: string, repo?: string | null) => run("agents_add", { kind: "note", message, repo: repo || null });
export const replyToPost = (postId: string, message: string, resolve: boolean) => run("agents_reply", { postId, message, resolve });
export const markDone = (postId: string) => run("agents_set", { postId, action: "done" });
export const reopenPost = (postId: string) => run("agents_set", { postId, action: "reopen" });
export const deferPost = (postId: string) => run("agents_set", { postId, action: "later" });
export const dismissItem = (key: string, undo = false) => run("agents_dismiss", { key, undo });
export const replyOnMachine = (machineId: string, postId: string, message: string) => run("agents_remote_reply", { machineId, postId, message });
export const sendToThread = (threadId: string, message: string) => invoke<void>("agents_thread_send", { threadId, message });
export const showThread = (threadId: string) => invoke<unknown>("agents_thread_show", { threadId });
export const answerWorkflow = (runId: string, waitName: string, choice: string) => run("agents_workflow_answer", { runId, waitName, choice });
export const addMachine = (name: string, url: string, token: string) => run("agents_machine_add", { name, url, token });
export const removeMachine = (id: string) => run("agents_machine_remove", { id });
export const apiToken = (rotate = false) => invoke<string>("agents_api_token", { rotate });
export const tailscaleStatus = () =>
  invoke<{ installed: boolean; running: boolean; dnsName: string | null; ipv4: string | null }>("agents_tailscale");

export async function configureApi(c: Pick<ApiStatus, "enabled" | "bind" | "port" | "notify">): Promise<ApiStatus> {
  const status = await invoke<ApiStatus>("agents_api_configure", c);
  await refreshBoard();
  return status;
}

const blobUrls = new Map<string, string>();

/** A screenshot as a `blob:` URL (the CSP allows blob images, never remote ones). */
export async function attachmentUrl(id: string): Promise<string | null> {
  const cached = blobUrls.get(id);
  if (cached) return cached;
  const r = await invoke<{ mime: string; dataBase64: string } | null>("agents_attachment", { id });
  if (!r) return null;
  const bin = atob(r.dataBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
  blobUrls.set(id, url);
  return url;
}
