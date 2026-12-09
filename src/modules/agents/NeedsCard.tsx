import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock, MessageSquare, X } from "lucide-react";
import { Button, Dialog } from "@/design/ui";
import { attachmentUrl } from "@/data/agents";
import { ageLabel, overlapLabel, overlapsFor, type BoardState, type NeedsItem, type Post } from "@/domain/agents";
import { useItemActions, useSelected } from "./boardContext";

export interface CardHandlers {
  /** One-tap answer: sent after a short, undoable delay. */
  choose: (item: NeedsItem, answer: string) => void;
  /** Typed reply: sent now. */
  reply: (item: NeedsItem, text: string) => Promise<void>;
  later: (item: NeedsItem) => void;
  dismiss: (item: NeedsItem) => void;
  openThread: (threadId: string) => void;
  undo: () => void;
}

const firstLine = (s: string) => s.split("\n")[0]!.slice(0, 160);

function titleAndBody(item: NeedsItem): { title: string; body: string | null } {
  if (item.kind === "post") {
    const p = item.post;
    if (p.topic) return { title: p.topic, body: p.message };
    const rest = p.message.split("\n").slice(1).join("\n").trim();
    return { title: firstLine(p.message), body: rest || (p.message.length > 160 ? p.message : null) };
  }
  if (item.kind === "t3-request") return { title: item.thread.title, body: item.request.summary };
  return { title: firstLine(item.question.prompt), body: item.question.prompt.includes("\n") || item.question.prompt.length > 160 ? item.question.prompt : null };
}

function choicesOf(item: NeedsItem): { choices: string[]; recommended: string | null; multi: boolean } {
  if (item.kind === "post") return { choices: item.post.choices, recommended: item.post.recommended, multi: item.post.multiSelect };
  if (item.kind === "t3-question") return { choices: item.question.choices, recommended: null, multi: false };
  return { choices: [], recommended: null, multi: false };
}

function threadIdOf(item: NeedsItem, board: BoardState): string | null {
  if (item.kind === "t3-request") return item.thread.id;
  if (item.kind === "post" && !item.machineId && item.post.threadId && board.t3.threads.some((t) => t.id === item.post.threadId)) return item.post.threadId;
  return null;
}

function Screenshots({ post }: { post: Post }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all(post.attachments.map((a) => attachmentUrl(a.id).catch(() => null))).then((u) => live && setUrls(u.filter((x): x is string => !!x)));
    return () => void (live = false);
  }, [post.attachments]);
  if (!urls.length) return null;
  return (
    <div className="agents-shots">
      {urls.map((u, i) => (
        <button key={u} className="icon-btn" style={{ width: "auto", height: "auto", padding: 0 }} aria-label={`Screenshot ${i + 1}`} onClick={() => setOpen(u)}>
          <img className="agents-shot" src={u} alt={`Screenshot ${i + 1} from ${post.agent}`} />
        </button>
      ))}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title="Screenshot">
        <div className="dialog-body">{open && <img className="agents-shot-full" src={open} alt="Screenshot" />}</div>
      </Dialog>
    </div>
  );
}

export function NeedsCard({ item, board, pending, handlers, now }: { item: NeedsItem; board: BoardState; pending: string | null; handlers: CardHandlers; now: number }) {
  const { selected, select } = useSelected(item.key);
  const replyRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const { title, body } = titleAndBody(item);
  const { choices, recommended, multi } = choicesOf(item);
  const threadId = threadIdOf(item, board);
  const asleep = item.kind === "post" && item.asleep;
  const post = item.kind === "post" ? item.post : null;
  const remote = item.kind === "post" && !!item.machineId;
  const overlaps = post && !remote ? overlapsFor(board, { postId: post.id }) : threadId ? overlapsFor(board, { threadId }) : [];

  useEffect(() => {
    if (selected) cardRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const choose = (c: string) => {
    if (asleep || pending) return;
    if (multi) {
      setPicked((s) => {
        const n = new Set(s);
        if (n.has(c)) n.delete(c);
        else n.add(c);
        return n;
      });
    } else handlers.choose(item, c);
  };
  const sendText = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      await handlers.reply(item, t);
      setText("");
    } finally {
      setSending(false);
    }
  };

  useItemActions(item.key, {
    pick: (n) => choices[n - 1] !== undefined && choose(choices[n - 1]!),
    reply: () => replyRef.current?.focus(),
    done: () => handlers.dismiss(item),
    open: () => threadId && handlers.openThread(threadId),
  });

  const meta = item.kind === "post"
    ? [item.post.repo, item.post.agent, item.machine]
    : item.kind === "t3-request"
      ? [item.thread.repo, `${item.thread.provider} · T3`, item.thread.machine]
      : [item.question.workflowName, "T3 workflow", item.machine];

  return (
    <article ref={cardRef} className="agents-card" data-selected={selected || undefined} data-asleep={asleep || undefined} aria-label={title} tabIndex={-1} onFocus={select} onPointerDown={select}>
      <div className="agents-meta">
        {meta.filter(Boolean).map((m, i) => <span key={i} className={i === 0 ? "agents-repo" : undefined}>{m}</span>)}
        <span title={new Date(item.createdAt).toLocaleString()}>{ageLabel(item.createdAt, now)}</span>
        {post?.state === "blocked" && <span>blocked</span>}
        {asleep && <span>asleep</span>}
      </div>
      <div className="agents-title">{title}</div>
      {body && <div className="agents-body">{body}</div>}
      {post?.details && (
        <details className="agents-details">
          <summary>Details</summary>
          <div className="agents-body">{post.details}</div>
        </details>
      )}
      {post && !remote && post.attachments.length > 0 && <Screenshots post={post} />}
      {overlaps.map((o) => (
        <div key={`${o.kind}:${o.key}`} className="agents-warn"><AlertTriangle size={13} strokeWidth={2} /> {overlapLabel(o, { postId: post?.id, threadId })}</div>
      ))}
      {post && post.replies.length > 0 && (
        <div className="agents-replies">
          {post.replies.map((r) => <div key={r.id}><strong>{r.author}:</strong> {r.message}</div>)}
        </div>
      )}
      {choices.length > 0 && (
        <div className="agents-choices" role="group" aria-label="Answers">
          {choices.map((c, i) => (
            <button key={c} type="button" className="agents-choice" disabled={asleep || !!pending} aria-pressed={multi ? picked.has(c) : undefined} onClick={() => choose(c)}>
              <span className="agents-choice-n" aria-hidden>{i + 1}</span>
              <span className="agents-choice-text">{c}</span>
              {c === recommended && <span className="agents-rec">Recommended</span>}
            </button>
          ))}
          {multi && (
            <Button size="sm" variant="primary" className="agents-more" disabled={!picked.size || !!pending} onClick={() => handlers.choose(item, choices.filter((c) => picked.has(c)).join(", "))}>
              Send {picked.size || ""} selected
            </Button>
          )}
        </div>
      )}
      {pending ? (
        <div className="agents-pending" role="status">
          <Clock size={13} />
          <span className="grow">Sending “{pending}”…</span>
          <Button size="sm" variant="ghost" onClick={handlers.undo}>Undo <span className="kbd">Z</span></Button>
        </div>
      ) : (
        item.kind !== "t3-question" && (
          <div className="agents-reply">
            <input
              ref={replyRef}
              className="input"
              value={text}
              disabled={asleep}
              placeholder={item.kind === "t3-request" ? "Reply in the T3 thread…" : "Reply…"}
              aria-label={`Reply to ${title}`}
              maxLength={4000}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void sendText();
                if (e.key === "Escape") (e.target as HTMLInputElement).blur();
              }}
            />
            <Button size="sm" disabled={!text.trim() || sending || asleep} onClick={() => void sendText()}>Send</Button>
          </div>
        )
      )}
      <div className="agents-actions">
        {threadId && <Button size="sm" variant="ghost" onClick={() => handlers.openThread(threadId)}><MessageSquare strokeWidth={1.75} /> Thread</Button>}
        {item.kind === "post" && !item.machineId && <Button size="sm" variant="ghost" onClick={() => handlers.later(item)}><Clock strokeWidth={1.75} /> Later</Button>}
        <span className="grow" />
        {!(item.kind === "post" && item.machineId) && <Button size="sm" variant="ghost" onClick={() => handlers.dismiss(item)}><X strokeWidth={1.75} /> Dismiss</Button>}
      </div>
    </article>
  );
}
