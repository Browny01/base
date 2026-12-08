import type { Page } from "@playwright/test";

/**
 * Fakes the Tauri bridge in the browser so the agent board (desktop-only) can
 * be driven end to end. Workspace `db_*` commands get a tiny in-memory store;
 * `agents_*` commands serve a fixed board and record every call in
 * `window.__agentCalls` so tests can assert what would reach Rust.
 */
export async function mockDesktop(page: Page) {
  await page.addInitScript(() => {
    const now = Date.now();
    const min = 60_000;
    const iso = (t: number) => new Date(t).toISOString();
    const post = (id: string, over: Record<string, unknown>) => ({
      id, createdAt: now - 10 * min, updatedAt: now - 10 * min, agent: "codex", source: "mcp", machine: "studio", repo: "base", branch: null, topic: null,
      to: null, state: "working", message: "", details: null, threadId: null, choices: [], multiSelect: false, recommended: null, attachments: [], touches: [],
      hasCallback: false, resolvedAt: null as number | null, resolvedBy: null, replies: [], ...over,
    });
    const board = {
      generatedAt: now, machine: "studio",
      needsYou: [
        post("p-migrate", {
          agent: "claude", state: "needs-you", branch: "feature/search", topic: "Search index migration", createdAt: now - 25 * min,
          message: "The search index needs a rebuild. Run it now or after the release?", details: "Rebuild takes ~4 minutes on the sample workspace.",
          choices: ["Rebuild now", "After the release", "Skip it"], recommended: "Rebuild now", touches: ["src/data/search.ts"],
        }),
        post("p-copy", { agent: "cursor", state: "blocked", repo: "site", topic: "Pricing copy", message: "<b>Which</b> headline should ship?", createdAt: now - 5 * min, choices: ["Plain", "Bold"] }),
      ],
      tasks: [post("t-1", { agent: "you", source: "human", state: "todo", message: "Add a dark-mode screenshot to the README" })],
      working: [post("w-1", { agent: "claude", branch: "feature/search", message: "Rewriting the tokenizer", touches: ["src/data/search.ts"] })],
      updates: [
        post("u-1", { state: "done", message: "Fixed the flaky calendar test", resolvedAt: now - 30 * min }),
        post("u-2", { agent: "you", source: "human", state: "note", message: "Release freeze starts Friday", resolvedAt: now - 26 * 3600_000 }),
      ],
      t3: {
        status: { kind: "ok" },
        threads: [
          { id: "th-run", machine: "studio", repo: "base", title: "Agent board polish", provider: "claudeAgent", branch: "feature/agent-board", runStatus: "running",
            latestMessage: "Running the e2e suite", updatedAt: iso(now - 2 * min), pullRequests: [{ number: 15, url: "https://github.com/example/base/pull/15", state: "open", title: "Agent board" }],
            pendingRequests: [{ id: "req-1", threadId: "th-run", kind: "approval", summary: "Approve running npm install?", createdAt: iso(now - 15 * min) }] },
          { id: "th-fail", machine: "studio", repo: "site", title: "Image pipeline", provider: "codex", branch: "main", runStatus: "failed", latestMessage: null,
            updatedAt: iso(now - 40 * min), pullRequests: [], pendingRequests: [] },
        ],
        workflowQuestions: [],
      },
      overlaps: [{ kind: "branch", repo: "base", key: "feature/search", members: [
        { agent: "claude", machine: "studio", postId: "p-migrate", threadId: null },
        { agent: "claude", machine: "studio", postId: "w-1", threadId: null },
        { agent: "codex", machine: "laptop", postId: null, threadId: "th-x" },
      ] }],
      machines: [{ id: "m-1", name: "laptop", url: "http://laptop.tailnet.ts.net:3737", status: "asleep", error: null, lastSeen: now - 3 * 3600_000,
        board: { machine: "laptop", needsYou: [], tasks: [], working: [], threads: [] } }],
      dismissed: [] as string[],
      api: { enabled: false, running: false, bind: "127.0.0.1", port: 3737, url: null, error: null, notify: true },
    };

    const calls: Array<{ cmd: string; args: unknown }> = [];
    const tables = new Map<string, Map<string, { id: string; workspaceId?: string }>>();
    const workspaces: unknown[] = [];
    const table = (t: string) => tables.get(t) ?? tables.set(t, new Map()).get(t)!;
    const callbacks = new Map<number, (v: unknown) => void>();
    let nextId = 1;

    const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
      db_open: () => null,
      db_list_workspaces: () => workspaces,
      db_put_workspace: (a) => void workspaces.push(a.workspace),
      db_list: (a) => [...table(a.table as string).values()].filter((r) => r.workspaceId === a.workspaceId),
      db_put_many: (a) => { for (const r of a.records as Array<{ id: string }>) table(a.table as string).set(r.id, r); },
      db_delete_many: (a) => { for (const id of a.ids as string[]) table(a.table as string).delete(id); },
      db_count: (a) => [...table(a.table as string).values()].filter((r) => r.workspaceId === a.workspaceId).length,
      db_read_cache: () => null,
      db_list_activity: () => [],
      db_list_page_versions: () => [],
      db_get_attachment: () => null,
      backup_list: () => [],
      backup_read: () => null,
      agents_board: () => ({ ...board, generatedAt: Date.now() }),
      agents_reply: (a) => {
        if (a.resolve) board.needsYou = board.needsYou.filter((p) => p.id !== a.postId);
      },
      agents_dismiss: (a) => {
        board.dismissed = a.undo ? board.dismissed.filter((k) => k !== a.key) : [...board.dismissed, a.key as string];
      },
      agents_add: (a) => {
        const p = post(`n-${nextId++}`, { agent: "you", source: "human", state: a.kind === "task" ? "todo" : "note", message: a.message, createdAt: Date.now() });
        if (a.kind === "task") board.tasks = [p, ...board.tasks];
        else board.updates = [{ ...p, resolvedAt: Date.now() }, ...board.updates];
      },
      agents_api_token: () => "test-token-not-a-secret",
      agents_tailscale: () => ({ installed: false, running: false, dnsName: null, ipv4: null }),
    };

    Object.assign(window, {
      __agentCalls: calls,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
        transformCallback(cb: (v: unknown) => void) {
          const id = nextId++;
          callbacks.set(id, cb);
          return id;
        },
        unregisterCallback(id: number) {
          callbacks.delete(id);
        },
        async invoke(cmd: string, args: Record<string, unknown> = {}) {
          if (cmd.startsWith("agents_")) calls.push({ cmd, args });
          if (cmd === "plugin:event|listen") return nextId++;
          const h = handlers[cmd];
          return h ? h(args) ?? null : null;
        },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
    });
  });
}

export const agentCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __agentCalls: Array<{ cmd: string; args: Record<string, unknown> }> }).__agentCalls);
