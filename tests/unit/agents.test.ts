import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ageLabel, answerText, createAnswerQueue, groupUpdates, headline, inProgress, needsYou, overlapLabel, overlapsFor, repoList, summarize, tasks,
  t3RequestKey, type BoardState, type Post, type T3Thread,
} from "@/domain/agents";

const NOW = new Date(2026, 11, 8, 12, 0, 0).getTime();
const MIN = 60_000;

function post(id: string, over: Partial<Post> = {}): Post {
  return {
    id, createdAt: NOW - 10 * MIN, updatedAt: NOW - 10 * MIN, agent: "codex", source: "mcp", machine: "box", repo: "base", branch: null, topic: null, to: null,
    state: "working", message: `message ${id}`, details: null, threadId: null, choices: [], multiSelect: false, recommended: null, attachments: [], touches: [],
    hasCallback: false, resolvedAt: null, resolvedBy: null, replies: [], ...over,
  };
}

function thread(id: string, over: Partial<T3Thread> = {}): T3Thread {
  return {
    id, machine: "box", repo: "base", title: `thread ${id}`, provider: "claudeAgent", branch: "main", runStatus: "running", latestMessage: null,
    updatedAt: new Date(NOW - 5 * MIN).toISOString(), pullRequests: [], pendingRequests: [], ...over,
  };
}

function board(over: Partial<BoardState> = {}): BoardState {
  return {
    generatedAt: NOW, machine: "box", needsYou: [], tasks: [], working: [], updates: [],
    t3: { status: { kind: "ok" }, threads: [], workflowQuestions: [] }, overlaps: [], machines: [], dismissed: [],
    api: { enabled: false, running: false, bind: "127.0.0.1", port: 3737, url: null, error: null, notify: true }, ...over,
  };
}

describe("needs you", () => {
  it("merges questions, T3 requests, workflow questions and other machines, longest-waiting first", () => {
    const b = board({
      needsYou: [post("q1", { state: "needs-you", createdAt: NOW - 2 * MIN }), post("q2", { state: "blocked", createdAt: NOW - 30 * MIN, repo: "web" })],
      t3: {
        status: { kind: "ok" },
        threads: [thread("t1", { pendingRequests: [{ id: "r1", threadId: "t1", kind: "user_input", summary: "Approve?", createdAt: new Date(NOW - 20 * MIN).toISOString() }] })],
        workflowQuestions: [{ runId: "run", waitName: "pick", workflowName: "release", prompt: "Ship?", choices: ["yes", "no"], createdAt: new Date(NOW - MIN).toISOString() }],
      },
      machines: [{ id: "m1", name: "laptop", url: "u", status: "asleep", error: null, lastSeen: null,
        board: { machine: "laptop", needsYou: [post("rq", { state: "needs-you", createdAt: NOW - 60 * MIN })], tasks: [], working: [], threads: [] } }],
    });
    const items = needsYou(b);
    expect(items.map((i) => i.key)).toEqual(["m1:rq", "post_q2".replace("post_", ""), t3RequestKey({ id: "r1" } as never), "q1", "t3:q:run:pick"]);
    const remote = items[0]!;
    expect(remote.kind === "post" && remote.asleep && remote.machine).toBe("laptop");
  });

  it("filters by repo and hides dismissed T3 items", () => {
    const b = board({
      needsYou: [post("a", { state: "needs-you" }), post("b", { state: "needs-you", repo: "web" })],
      t3: { status: { kind: "ok" }, threads: [thread("t1", { pendingRequests: [{ id: "r1", threadId: "t1", kind: "approval", summary: "", createdAt: "" }] })], workflowQuestions: [] },
      dismissed: ["t3:req:r1"],
    });
    expect(needsYou(b).map((i) => i.key)).toEqual(["a", "b"]);
    expect(needsYou(b, "WEB").map((i) => i.key)).toEqual(["b"]);
  });
});

describe("in progress", () => {
  it("shows active and recently failed threads, and agents not already shown by their thread", () => {
    const b = board({
      t3: {
        status: { kind: "ok" },
        threads: [
          thread("run"),
          thread("failed", { runStatus: "failed", updatedAt: new Date(NOW - 2 * 3600_000).toISOString() }),
          thread("old-fail", { runStatus: "failed", updatedAt: new Date(NOW - 30 * 3600_000).toISOString() }),
          thread("done", { runStatus: "completed" }),
        ],
        workflowQuestions: [],
      },
      working: [post("w1", { threadId: "run" }), post("w2", { agent: "cursor" })],
    });
    const rows = inProgress(b, "", NOW);
    expect(rows.map((r) => r.key)).toEqual(["local:failed", "local:run", "local:w2"]);
    const s = summarize(b, "", NOW);
    expect(s).toMatchObject({ running: 2, failed: 1, waiting: 0 });
  });
});

describe("summary, tasks and updates", () => {
  it("counts done today and headlines", () => {
    const b = board({
      tasks: [post("t1", { state: "todo", createdAt: NOW - MIN }), post("t2", { state: "todo", createdAt: NOW - 2 * MIN })],
      updates: [post("d1", { state: "done", resolvedAt: NOW - MIN }), post("d2", { state: "done", resolvedAt: NOW - 26 * 3600_000 }), post("n1", { state: "note", resolvedAt: NOW })],
      needsYou: [post("q", { state: "needs-you" })],
    });
    const s = summarize(b, "", NOW);
    expect(s.doneToday).toBe(1);
    expect(s.tasks).toBe(2);
    expect(headline(s)).toBe("1 waiting on you");
    expect(headline({ ...s, waiting: 0 })).toBe("Nothing needs you");
    expect(tasks(b).map((t) => t.post.id)).toEqual(["t1", "t2"]);
    const groups = groupUpdates(b.updates, "", NOW);
    expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday"]);
    expect(groups[0]!.items.map((p) => p.id)).toEqual(["d1", "n1"]);
  });

  it("lists repos from every source once", () => {
    const b = board({ needsYou: [post("a", { repo: "Base" })], updates: [post("b", { repo: "base" })], t3: { status: { kind: "ok" }, threads: [thread("t", { repo: "web" })], workflowQuestions: [] } });
    expect(repoList(b)).toEqual(["Base", "web"]);
  });
});

describe("overlaps", () => {
  it("finds the groups for a post and names the other agents", () => {
    const b = board({ overlaps: [{ kind: "branch", repo: "base", key: "main", members: [
      { agent: "codex", machine: "box", postId: "p1", threadId: null },
      { agent: "claude", machine: "box", postId: null, threadId: "t1" },
    ] }] });
    const o = overlapsFor(b, { postId: "p1" });
    expect(o).toHaveLength(1);
    expect(overlapLabel(o[0]!, { postId: "p1" })).toBe("Also on branch main: claude");
    expect(overlapsFor(b, { postId: "nope" })).toEqual([]);
  });
});

describe("labels", () => {
  it("formats ages and multi-select answers", () => {
    expect(ageLabel(NOW - 10_000, NOW)).toBe("now");
    expect(ageLabel(NOW - 4 * MIN, NOW)).toBe("4m");
    expect(ageLabel(NOW - 3 * 3600_000, NOW)).toBe("3h");
    expect(ageLabel(NOW - 2 * 86_400_000, NOW)).toBe("2d");
    expect(answerText(["a", "b", "c"], ["c", "a"])).toBe("a, c");
  });
});

describe("answer queue", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("sends after the delay unless undone", async () => {
    const sent: string[] = [];
    const changes = vi.fn();
    const q = createAnswerQueue(6000, changes, () => {});
    q.queue({ id: "a", label: "yes", send: async () => void sent.push("a") });
    q.queue({ id: "b", label: "no", send: async () => void sent.push("b") });
    expect(q.isPending("a")).toBe(true);
    expect(q.undoLast()?.id).toBe("b");
    vi.advanceTimersByTime(5999);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect(sent).toEqual(["a"]);
    expect(q.size).toBe(0);
    expect(q.undoLast()).toBeNull();
    expect(changes).toHaveBeenCalled();
  });

  it("re-queuing replaces, flush sends now, failures are reported", async () => {
    const sent: string[] = [];
    const errors: unknown[] = [];
    const q = createAnswerQueue(6000, () => {}, (e) => errors.push(e));
    q.queue({ id: "a", label: "1", send: async () => void sent.push("a1") });
    q.queue({ id: "a", label: "2", send: async () => void sent.push("a2") });
    q.queue({ id: "x", label: "boom", send: () => Promise.reject(new Error("offline")) });
    expect(q.size).toBe(2);
    q.flush();
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toEqual(["a2"]);
    expect(errors).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(sent).toEqual(["a2"]);
  });
});
