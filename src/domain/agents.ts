/**
 * Agent board: types shared with the Rust side (src-tauri/src/agents) and the
 * pure logic the board view derives from them. No React, no platform APIs.
 */

export type WorkState = "working" | "needs-you" | "blocked" | "todo" | "done" | "note";
export type PostSource = "mcp" | "http" | "human";

export interface AttachmentRef { id: string; mime: string; bytes: number }

export interface Reply {
  id: string;
  postId: string;
  createdAt: number;
  author: string;
  source: PostSource;
  message: string;
}

export interface Post {
  id: string;
  createdAt: number;
  updatedAt: number;
  agent: string;
  source: PostSource;
  machine: string;
  repo: string | null;
  branch: string | null;
  topic: string | null;
  to: string | null;
  state: WorkState;
  message: string;
  details: string | null;
  threadId: string | null;
  choices: string[];
  multiSelect: boolean;
  recommended: string | null;
  attachments: AttachmentRef[];
  touches: string[];
  hasCallback: boolean;
  resolvedAt: number | null;
  resolvedBy: string | null;
  replies: Reply[];
}

export interface T3Request { id: string; threadId: string; kind: string; summary: string; createdAt: string }
export interface T3PullRequest { number: number; repository: string; url: string }

export interface T3Thread {
  id: string;
  machine: string;
  repo: string;
  title: string;
  provider: string;
  branch: string | null;
  runStatus: string;
  latestMessage: string | null;
  updatedAt: string;
  pullRequests: T3PullRequest[];
  pendingRequests: T3Request[];
}

export interface WorkflowQuestion { runId: string; waitName: string; workflowName: string; prompt: string; choices: string[]; createdAt: string }

export type T3Status =
  | { kind: "not-installed" }
  | { kind: "ok" }
  | { kind: "unsupported-schema"; missing: string[] }
  | { kind: "error"; message: string };

export interface OverlapMember { agent: string; machine: string; postId: string | null; threadId: string | null }
export interface Overlap { kind: "branch" | "touch"; repo: string | null; key: string; members: OverlapMember[] }

export interface RemoteBoard { machine: string; needsYou: Post[]; tasks: Post[]; working: Post[]; threads: T3Thread[] }

export interface MachineView {
  id: string;
  name: string;
  url: string;
  status: "online" | "asleep" | "error";
  error: string | null;
  lastSeen: number | null;
  board: RemoteBoard | null;
}

export interface ApiStatus {
  enabled: boolean;
  running: boolean;
  bind: string;
  port: number;
  url: string | null;
  error: string | null;
  notify: boolean;
}

export interface BoardState {
  generatedAt: number;
  machine: string;
  needsYou: Post[];
  tasks: Post[];
  working: Post[];
  updates: Post[];
  t3: { status: T3Status; threads: T3Thread[]; workflowQuestions: WorkflowQuestion[] };
  overlaps: Overlap[];
  machines: MachineView[];
  dismissed: string[];
  api: ApiStatus;
}

export const ACTIVE_T3 = new Set(["queued", "preparing", "starting", "running", "waiting"]);
const FAILED_FOR_MS = 24 * 3600_000;

/** One card in "Needs you". */
export type NeedsItem =
  | { kind: "post"; key: string; post: Post; machineId: string | null; machine: string; asleep: boolean; createdAt: number }
  | { kind: "t3-request"; key: string; request: T3Request; thread: T3Thread; createdAt: number }
  | { kind: "t3-question"; key: string; question: WorkflowQuestion; machine: string; createdAt: number };

/** One row in "In progress". */
export type ProgressRow =
  | { kind: "thread"; key: string; thread: T3Thread; machineId: string | null; asleep: boolean; failed: boolean; updatedAt: number }
  | { kind: "agent"; key: string; post: Post; machineId: string | null; asleep: boolean; updatedAt: number };

export const ALL_REPOS = "";
/** The author name the board uses for the person. */
export const YOU = "you";

export const t3RequestKey = (r: T3Request) => `t3:req:${r.id}`;
export const t3QuestionKey = (q: WorkflowQuestion) => `t3:q:${q.runId}:${q.waitName}`;

const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
};

const sameRepo = (filter: string, repo: string | null | undefined) =>
  filter === ALL_REPOS || (!!repo && repo.toLowerCase() === filter.toLowerCase());

/** Remote machines' boards, with whether each is asleep. */
function remotes(b: BoardState) {
  return b.machines.filter((m) => m.board).map((m) => ({ m, board: m.board!, asleep: m.status !== "online" }));
}

/** Every repo the board knows about, sorted, for the filter. */
export function repoList(b: BoardState): string[] {
  const set = new Map<string, string>();
  const add = (r: string | null | undefined) => r && !set.has(r.toLowerCase()) && set.set(r.toLowerCase(), r);
  for (const p of [...b.needsYou, ...b.tasks, ...b.working, ...b.updates]) add(p.repo);
  for (const t of b.t3.threads) add(t.repo);
  for (const { board } of remotes(b)) {
    for (const p of [...board.needsYou, ...board.tasks, ...board.working]) add(p.repo);
    for (const t of board.threads) add(t.repo);
  }
  return [...set.values()].sort((a, c) => a.localeCompare(c));
}

/** Questions, approvals and blocked agents, longest-waiting first. */
export function needsYou(b: BoardState, repo: string = ALL_REPOS): NeedsItem[] {
  const hidden = new Set(b.dismissed);
  const out: NeedsItem[] = [];
  for (const post of b.needsYou) {
    if (sameRepo(repo, post.repo)) out.push({ kind: "post", key: post.id, post, machineId: null, machine: b.machine, asleep: false, createdAt: post.createdAt });
  }
  for (const thread of b.t3.threads) {
    if (!sameRepo(repo, thread.repo)) continue;
    for (const request of thread.pendingRequests) {
      const key = t3RequestKey(request);
      if (!hidden.has(key)) out.push({ kind: "t3-request", key, request, thread, createdAt: time(request.createdAt) });
    }
  }
  if (repo === ALL_REPOS) {
    for (const question of b.t3.workflowQuestions) {
      const key = t3QuestionKey(question);
      if (!hidden.has(key)) out.push({ kind: "t3-question", key, question, machine: b.machine, createdAt: time(question.createdAt) });
    }
  }
  for (const { m, board, asleep } of remotes(b)) {
    for (const post of board.needsYou) {
      if (sameRepo(repo, post.repo)) out.push({ kind: "post", key: `${m.id}:${post.id}`, post, machineId: m.id, machine: m.name, asleep, createdAt: post.createdAt });
    }
  }
  return out.sort((a, c) => a.createdAt - c.createdAt);
}

/** Open tasks: the person's own and ones agents left, newest first. */
export function tasks(b: BoardState, repo: string = ALL_REPOS): Array<{ post: Post; machineId: string | null }> {
  const local = b.tasks.filter((p) => sameRepo(repo, p.repo)).map((post) => ({ post, machineId: null }));
  const remote = remotes(b).flatMap(({ m, board }) => board.tasks.filter((p) => sameRepo(repo, p.repo)).map((post) => ({ post, machineId: m.id })));
  return [...local, ...remote].sort((a, c) => c.post.createdAt - a.post.createdAt);
}

/** Running T3 threads, recently failed ones, and agents that posted a working status. */
export function inProgress(b: BoardState, repo: string = ALL_REPOS, now = Date.now()): ProgressRow[] {
  const rows: ProgressRow[] = [];
  const threadIds = new Set<string>();
  const addThreads = (threads: T3Thread[], machineId: string | null, asleep: boolean) => {
    for (const thread of threads) {
      if (!sameRepo(repo, thread.repo)) continue;
      const updatedAt = time(thread.updatedAt);
      const failed = thread.runStatus === "failed" && now - updatedAt < FAILED_FOR_MS;
      if (!ACTIVE_T3.has(thread.runStatus) && !failed) continue;
      threadIds.add(thread.id);
      rows.push({ kind: "thread", key: `${machineId ?? "local"}:${thread.id}`, thread, machineId, asleep, failed, updatedAt });
    }
  };
  const addAgents = (posts: Post[], machineId: string | null, asleep: boolean) => {
    for (const post of posts) {
      // An agent running in a listed T3 thread is already shown by that thread.
      if (!sameRepo(repo, post.repo) || (post.threadId && threadIds.has(post.threadId))) continue;
      rows.push({ kind: "agent", key: `${machineId ?? "local"}:${post.id}`, post, machineId, asleep, updatedAt: post.updatedAt });
    }
  };
  addThreads(b.t3.threads, null, false);
  for (const { m, board, asleep } of remotes(b)) addThreads(board.threads, m.id, asleep);
  addAgents(b.working, null, false);
  for (const { m, board, asleep } of remotes(b)) addAgents(board.working, m.id, asleep);
  const rank = (r: ProgressRow) => (r.kind === "thread" && r.failed ? 0 : 1);
  return rows.sort((a, c) => rank(a) - rank(c) || c.updatedAt - a.updatedAt);
}

export interface Summary {
  waiting: number;
  running: number;
  failed: number;
  tasks: number;
  doneToday: number;
}

export function summarize(b: BoardState, repo: string = ALL_REPOS, now = Date.now()): Summary {
  const rows = inProgress(b, repo, now);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return {
    waiting: needsYou(b, repo).length,
    running: rows.filter((r) => !(r.kind === "thread" && r.failed)).length,
    failed: rows.filter((r) => r.kind === "thread" && r.failed).length,
    tasks: tasks(b, repo).length,
    doneToday: b.updates.filter((p) => sameRepo(repo, p.repo) && p.state === "done" && (p.resolvedAt ?? 0) >= start.getTime()).length,
  };
}

export function headline(s: Summary): string {
  return s.waiting === 0 ? "Nothing needs you" : `${s.waiting} waiting on you`;
}

export interface UpdateGroup { label: string; items: Post[] }

/** Updates grouped by local day: Today, Yesterday, then dates. */
export function groupUpdates(posts: Post[], repo: string = ALL_REPOS, now = Date.now()): UpdateGroup[] {
  const day = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const today = day(now);
  const groups = new Map<number, Post[]>();
  for (const p of posts) {
    if (!sameRepo(repo, p.repo)) continue;
    const k = day(p.resolvedAt ?? p.createdAt);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return [...groups.entries()]
    .sort((a, c) => c[0] - a[0])
    .map(([k, items]) => ({
      label: k === today ? "Today" : k === today - 86_400_000 ? "Yesterday" : new Date(k).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }),
      items,
    }));
}

/** Overlap groups that include this post or thread. */
export function overlapsFor(b: BoardState, ref: { postId?: string | null; threadId?: string | null }): Overlap[] {
  return b.overlaps.filter((o) => o.members.some((m) => (ref.postId && m.postId === ref.postId) || (ref.threadId && m.threadId === ref.threadId)));
}

export function overlapLabel(o: Overlap, self?: { postId?: string | null; threadId?: string | null }): string {
  const others = o.members.filter((m) => !(self && ((self.postId && m.postId === self.postId) || (self.threadId && m.threadId === self.threadId))));
  const who = [...new Set(others.map((m) => m.agent))].join(", ");
  const what = o.kind === "branch" ? `branch ${o.key}` : o.key;
  return `Also on ${what}: ${who}`;
}

/** "now", "4m", "3h", "2d". */
export function ageLabel(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86_400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86_400)}d`;
}

export const isoTime = time;

/** The reply sent for a one-tap answer; several picks are joined in choice order. */
export function answerText(choices: string[], picked: Iterable<string>): string {
  const set = new Set(picked);
  return choices.filter((c) => set.has(c)).join(", ");
}

/** Status shown for a T3 thread row. */
export function threadStatusLabel(status: string): string {
  switch (status) {
    case "waiting":
      return "Waiting";
    case "failed":
      return "Failed";
    case "queued":
    case "preparing":
    case "starting":
      return "Starting";
    default:
      return "Working";
  }
}

export interface PendingAnswer { id: string; label: string; send: () => Promise<void> }

/**
 * One-tap answers wait before sending so they can be undone (Bodo waits 6 s).
 * Pure timer logic: the view supplies `send` and re-renders on `onChange`.
 */
export function createAnswerQueue(delayMs: number, onChange: () => void, onError: (e: unknown) => void) {
  const pending = new Map<string, { answer: PendingAnswer; timer: ReturnType<typeof setTimeout> }>();
  const order: string[] = [];
  const remove = (id: string) => {
    const i = order.indexOf(id);
    if (i >= 0) order.splice(i, 1);
    pending.delete(id);
  };
  return {
    queue(answer: PendingAnswer) {
      this.cancel(answer.id);
      const timer = setTimeout(() => {
        remove(answer.id);
        onChange();
        answer.send().catch(onError);
      }, delayMs);
      pending.set(answer.id, { answer, timer });
      order.push(answer.id);
      onChange();
    },
    cancel(id: string): boolean {
      const p = pending.get(id);
      if (!p) return false;
      clearTimeout(p.timer);
      remove(id);
      onChange();
      return true;
    },
    /** Undoes the most recent pending answer; returns it. */
    undoLast(): PendingAnswer | null {
      const id = order[order.length - 1];
      if (!id) return null;
      const a = pending.get(id)!.answer;
      this.cancel(id);
      return a;
    },
    /** Sends everything now (when leaving the view). */
    flush() {
      for (const id of [...order]) {
        const p = pending.get(id)!;
        clearTimeout(p.timer);
        remove(id);
        p.answer.send().catch(onError);
      }
      onChange();
    },
    isPending: (id: string) => pending.has(id),
    get size() {
      return pending.size;
    },
  };
}
