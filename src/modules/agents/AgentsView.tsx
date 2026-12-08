import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot, ChevronDown, Link2 } from "lucide-react";
import { Button, Dialog, DropdownMenu, EmptyState } from "@/design/ui";
import { PaneBody, PaneHeader, usePane } from "@/app/shell/Pane";
import { isEditableTarget, isOverlayOpen } from "@/app/shortcuts";
import {
  addNote, addTask, answerWorkflow, deferPost, dismissItem, markDone, reopenPost, replyOnMachine, replyToPost, sendToThread, subscribeBoard, useAgents,
} from "@/data/agents";
import {
  ALL_REPOS, createAnswerQueue, groupUpdates, headline, inProgress, needsYou, repoList, summarize, tasks, type NeedsItem, type Post,
} from "@/domain/agents";
import { toast } from "@/state/toasts";
import { BoardContext, type ItemActions } from "./boardContext";
import { ConnectDialog } from "./ConnectDialog";
import { NeedsCard, type CardHandlers } from "./NeedsCard";
import { ProgressSection, Section, TasksSection, UpdatesSection } from "./sections";
import { ThreadDialog } from "./ThreadDialog";
import "./agents.css";

/** One-tap answers wait this long so they can be undone (Bodo: six seconds). */
const ANSWER_DELAY = 6000;
const STACK = 3;

const fail = (e: unknown) => void toast({ title: "Something went wrong", description: String(e), tone: "danger" });

function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export default function AgentsView({ scrollKey }: { scrollKey: string }) {
  const { focused } = usePane();
  const available = useAgents((s) => s.available);
  const board = useAgents((s) => s.board);
  const error = useAgents((s) => s.error);
  const now = useNow();
  const [repo, setRepo] = useState(ALL_REPOS);
  const [showAll, setShowAll] = useState(false);
  const [connect, setConnect] = useState(false);
  const [thread, setThread] = useState<string | null>(null);
  const [post, setPost] = useState<Post | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const actions = useRef(new Map<string, ItemActions>()).current;
  const taskRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const pendingLabels = useRef(new Map<string, string>()).current;

  useEffect(() => subscribeBoard(), []);

  const queue = useMemo(() => createAnswerQueue(ANSWER_DELAY, () => setTick((t) => t + 1), fail), []);
  // Leaving the board sends answers that are still waiting.
  useEffect(() => () => queue.flush(), [queue]);

  const view = useMemo(() => {
    if (!board) return null;
    return {
      repos: repoList(board),
      needs: needsYou(board, repo),
      tasks: tasks(board, repo),
      progress: inProgress(board, repo, now),
      updates: groupUpdates(board.updates, repo, now),
      summary: summarize(board, repo, now),
    };
  }, [board, repo, now]);

  const visibleNeeds = view ? (showAll ? view.needs : view.needs.slice(0, STACK)) : [];
  const order = useMemo(
    () => (view ? [...visibleNeeds.map((n) => n.key), ...view.tasks.map((t) => `task:${t.machineId ?? "local"}:${t.post.id}`), ...view.progress.map((r) => r.key)] : []),
    [view, visibleNeeds],
  );

  const handlers: CardHandlers = useMemo(() => {
    const sendAnswer = (item: NeedsItem, answer: string) => {
      if (item.kind === "post") return item.machineId ? replyOnMachine(item.machineId, item.post.id, answer) : replyToPost(item.post.id, answer, true);
      if (item.kind === "t3-question") return answerWorkflow(item.question.runId, item.question.waitName, answer);
      return sendToThread(item.thread.id, answer);
    };
    return {
      choose: (item, answer) => {
        pendingLabels.set(item.key, answer);
        queue.queue({ id: item.key, label: answer, send: () => sendAnswer(item, answer).finally(() => pendingLabels.delete(item.key)) });
      },
      reply: async (item, text) => {
        try {
          await sendAnswer(item, text);
          if (item.kind === "t3-request") toast({ title: "Sent to the thread", tone: "success", duration: 2500 });
        } catch (e) {
          fail(e);
          throw e;
        }
      },
      later: (item) => item.kind === "post" && void deferPost(item.post.id).then(() => toast({ title: "Moved to your tasks", duration: 2500 }), fail),
      dismiss: (item) => {
        if (item.kind === "post") {
          if (item.machineId) return;
          void markDone(item.post.id).then(() => toast({ title: "Dismissed", action: { label: "Undo", run: () => void reopenPost(item.post.id) }, duration: 4000 }), fail);
        } else {
          void dismissItem(item.key).then(() => toast({ title: "Hidden from the board", action: { label: "Undo", run: () => void dismissItem(item.key, true) }, duration: 4000 }), fail);
        }
      },
      openThread: setThread,
      undo: () => {
        const a = queue.undoLast();
        if (a) pendingLabels.delete(a.id);
      },
    };
  }, [queue, pendingLabels]);

  const onTaskDone = useCallback((p: Post) => {
    void markDone(p.id).then(() => toast({ title: "Task done", action: { label: "Undo", run: () => void reopenPost(p.id) }, duration: 4000 }), fail);
  }, []);

  // Keyboard: j/k move, 1–9 answer, r reply, e done, o open, z undo, c note (via "new"), t task.
  useEffect(() => {
    if (!focused || !available) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target) || isOverlayOpen()) return;
      const k = e.key;
      const at = selected ? order.indexOf(selected) : -1;
      const move = (d: number) => {
        if (!order.length) return;
        const next = at === -1 ? (d > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, at + d));
        setSelected(order[next]!);
      };
      const act = selected ? actions.get(selected) : undefined;
      if (k === "j" || k === "ArrowDown") return e.preventDefault(), move(1);
      if (k === "k" || k === "ArrowUp") return e.preventDefault(), move(-1);
      if (k === "z") return e.preventDefault(), handlers.undo();
      if (k === "t") return e.preventDefault(), taskRef.current?.focus();
      if (/^[1-9]$/.test(k) && act?.pick) return e.preventDefault(), act.pick(Number(k));
      if (k === "r" && act?.reply) return e.preventDefault(), act.reply();
      if (k === "e" && act?.done) return e.preventDefault(), act.done();
      if ((k === "o" || k === "Enter") && act?.open) return e.preventDefault(), act.open();
    };
    // "c" / ⌘N is the app-wide "new" shortcut; here it starts a note for your agents.
    const onNew = (e: Event) => {
      e.preventDefault();
      noteRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("base:new", onNew);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("base:new", onNew);
    };
  }, [focused, available, order, selected, actions, handlers]);

  const ctx = useMemo(() => ({ actions, selected, select: setSelected }), [actions, selected]);

  if (!available) {
    return (
      <>
        <PaneHeader />
        <PaneBody scrollKey={scrollKey}>
          <EmptyState icon={Bot} title="The agent board runs in the desktop app">
            Agents post to Base through a local API and Base reads T3 Code from this computer, so the board needs the Base desktop app.
          </EmptyState>
        </PaneBody>
      </>
    );
  }

  const s = view?.summary;
  const t3 = board?.t3.status;
  const t3Note =
    t3?.kind === "unsupported-schema" ? "T3 Code is installed, but its database version isn't one Base can read yet, so T3 threads aren't shown."
      : t3?.kind === "error" ? `Couldn't read T3 Code's state: ${t3.message}`
        : null;

  return (
    <>
      <PaneHeader actions={<Button size="sm" onClick={() => setConnect(true)}><Link2 strokeWidth={1.75} /> Connect</Button>} />
      <PaneBody scrollKey={scrollKey}>
        <BoardContext.Provider value={ctx}>
          <div className="agents-page">
            {error && !board && <div className="agents-notice">{error}</div>}
            {view && s && board && (
              <>
                <div className="agents-summary">
                  <h1 className="agents-headline" data-waiting={s.waiting > 0 || undefined}>{headline(s)}</h1>
                  <div className="agents-chips" aria-label="Summary">
                    <span className="agents-chip"><strong>{s.running}</strong> running</span>
                    {s.failed > 0 && <span className="agents-chip" data-tone="danger"><strong>{s.failed}</strong> failed</span>}
                    <span className="agents-chip"><strong>{s.tasks}</strong> tasks</span>
                    <span className="agents-chip"><strong>{s.doneToday}</strong> done today</span>
                  </div>
                  <DropdownMenu
                    align="end"
                    trigger={<Button size="sm" aria-label="Filter by repo">{repo || "All repos"} <ChevronDown strokeWidth={1.75} /></Button>}
                    items={[{ label: "All repos", checked: repo === ALL_REPOS, onSelect: () => setRepo(ALL_REPOS) }, ...view.repos.map((r) => ({ label: r, checked: repo === r, onSelect: () => setRepo(r) }))]}
                  />
                </div>
                {!board.api.running && (
                  <div className="agents-notice">
                    The Agent API is off, so agents can't post here yet. T3 threads on this computer still show. <button className="home-more" onClick={() => setConnect(true)}>Connect an agent</button>
                  </div>
                )}

                <Section title="Needs you" count={view.needs.length}>
                  {view.needs.length === 0 && <div className="agents-empty">Nothing needs you.</div>}
                  {visibleNeeds.map((item) => (
                    <NeedsCard key={item.key} item={item} board={board} now={now} handlers={handlers} pending={queue.isPending(item.key) ? pendingLabels.get(item.key) ?? "" : null} />
                  ))}
                  {view.needs.length > STACK && (
                    <Button size="sm" className="agents-more" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show fewer" : `Show all ${view.needs.length}`}</Button>
                  )}
                </Section>

                <TasksSection items={view.tasks} now={now} onDone={onTaskDone} taskRef={taskRef} noteRef={noteRef}
                  onAddTask={(t) => addTask(t, repo).catch(fail)} onAddNote={(t) => addNote(t, repo).then(() => void toast({ title: "Note left for your agents", duration: 2500 }), fail)} />

                <ProgressSection rows={view.progress} board={board} now={now} onOpenThread={setThread} onOpenPost={setPost} t3Note={t3Note} />

                <UpdatesSection groups={view.updates} now={now} />
              </>
            )}
          </div>
        </BoardContext.Provider>
      </PaneBody>
      {connect && board && <ConnectDialog api={board.api} onClose={() => setConnect(false)} />}
      {thread && <ThreadDialog threadId={thread} onClose={() => setThread(null)} />}
      {post && <PostDialog post={post} onClose={() => setPost(null)} />}
    </>
  );
}

/** An agent's working status, with a reply that reaches it through its inbox. */
function PostDialog({ post, onClose }: { post: Post; onClose: () => void }) {
  const [text, setText] = useState("");
  const send = () => text.trim() && void replyToPost(post.id, text.trim(), false).then(() => (toast({ title: `Sent to ${post.agent}`, tone: "success", duration: 2500 }), onClose()), fail);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={post.topic ?? post.agent} className="agents-thread-dialog"
      footer={<Button size="sm" variant="primary" disabled={!text.trim()} onClick={send}>Send to {post.agent}</Button>}>
      <div className="dialog-body">
        <div className="agents-meta">{[post.repo, post.branch, post.agent, post.machine].filter(Boolean).map((m, i) => <span key={i}>{m}</span>)}</div>
        <div className="agents-message" style={{ margin: "var(--space-3) 0" }}>{post.message}</div>
        {post.details && <div className="agents-body">{post.details}</div>}
        <textarea className="input" rows={3} value={text} placeholder={`Reply to ${post.agent}…`} aria-label="Reply" maxLength={4000} onChange={(e) => setText(e.target.value)} />
      </div>
    </Dialog>
  );
}
