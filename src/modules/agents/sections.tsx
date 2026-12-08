import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AlertTriangle, CheckCircle2, MessageSquare, PencilLine } from "lucide-react";
import { TaskCheck, Tooltip } from "@/design/ui";
import {
  ageLabel, overlapLabel, overlapsFor, threadStatusLabel, YOU, type BoardState, type Post, type ProgressRow, type UpdateGroup,
} from "@/domain/agents";

import { useItemActions, useSelected } from "./boardContext";

export function Section({ title, count, children, actions }: { title: string; count?: number; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="agents-section" aria-label={title}>
      <div className="agents-section-head">
        <h2>{title}</h2>
        {count !== undefined && count > 0 && <span className="faint">{count}</span>}
        {actions}
      </div>
      {children}
    </section>
  );
}

function useScrollIntoView(selected: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return ref;
}

const safeHttp = (url: string) => /^https?:\/\//i.test(url);
const openExternal = (url: string) => safeHttp(url) && window.open(url, "_blank", "noopener,noreferrer");

// ---- Your tasks -----------------------------------------------------------------

function TaskRow({ post, machineId, now, onDone }: { post: Post; machineId: string | null; now: number; onDone: (p: Post) => void }) {
  const key = `task:${machineId ?? "local"}:${post.id}`;
  const { selected, select } = useSelected(key);
  const ref = useScrollIntoView(selected);
  const remote = !!machineId;
  useItemActions(key, { done: () => !remote && onDone(post) });
  const from = post.agent.toLowerCase() === YOU ? null : post.agent;
  return (
    <div ref={ref} className="agents-row" data-selected={selected || undefined} onPointerDown={select} onFocus={select}>
      {remote ? <span className="agents-dot" data-status="asleep" /> : <TaskCheck checked={false} onToggle={() => onDone(post)} label={`Done: ${post.message}`} />}
      <div className="agents-row-main">
        <span className="agents-row-title">{post.topic ?? post.message}</span>
        {(from || post.repo) && <span className="agents-row-sub">{[post.repo, from && `from ${from}`, remote && post.machine].filter(Boolean).join(" · ")}</span>}
      </div>
      <span className="agents-row-end">{ageLabel(post.createdAt, now)}</span>
    </div>
  );
}

export function TasksSection({ items, now, onDone, onAddTask, onAddNote, taskRef, noteRef }: {
  items: Array<{ post: Post; machineId: string | null }>;
  now: number;
  onDone: (p: Post) => void;
  onAddTask: (text: string) => Promise<void>;
  onAddNote: (text: string) => Promise<void>;
  taskRef: RefObject<HTMLInputElement | null>;
  noteRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <Section title="Your tasks" count={items.length}>
      {items.length === 0 && <div className="agents-empty">No tasks. Agents can leave you quiet follow-ups here; they don't notify.</div>}
      <div className="agents-list">
        {items.map(({ post, machineId }) => <TaskRow key={`${machineId}:${post.id}`} post={post} machineId={machineId} now={now} onDone={onDone} />)}
      </div>
      <div className="agents-inputs">
        <QuickInput inputRef={taskRef} placeholder="+ Task" label="New task" onSubmit={onAddTask} />
        <QuickInput inputRef={noteRef} placeholder="Leave a note for your agents" label="Note for your agents" onSubmit={onAddNote} />
      </div>
    </Section>
  );
}

function QuickInput({ inputRef, placeholder, label, onSubmit }: { inputRef: RefObject<HTMLInputElement | null>; placeholder: string; label: string; onSubmit: (t: string) => Promise<void> }) {
  const [v, setV] = useState("");
  return (
    <input
      ref={inputRef}
      className="input"
      value={v}
      placeholder={placeholder}
      aria-label={label}
      maxLength={4000}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && v.trim()) void onSubmit(v.trim()).then(() => setV(""));
        if (e.key === "Escape") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

// ---- In progress --------------------------------------------------------------------

function ProgressRowView({ row, board, now, onOpenThread, onOpenPost }: { row: ProgressRow; board: BoardState; now: number; onOpenThread: (id: string) => void; onOpenPost: (p: Post) => void }) {
  const { selected, select } = useSelected(row.key);
  const ref = useScrollIntoView(selected);
  const local = !row.machineId;
  const open = () => local && (row.kind === "thread" ? onOpenThread(row.thread.id) : onOpenPost(row.post));
  useItemActions(row.key, { open });
  const status = row.asleep ? "asleep" : row.kind === "thread" ? (row.failed ? "failed" : row.thread.runStatus) : "running";
  const label = row.asleep ? "Asleep" : row.kind === "thread" ? threadStatusLabel(row.failed ? "failed" : row.thread.runStatus) : "Working";
  const overlaps = local ? overlapsFor(board, row.kind === "thread" ? { threadId: row.thread.id } : { postId: row.post.id, threadId: row.post.threadId }) : [];
  const t = row.kind === "thread" ? row.thread : null;
  const p = row.kind === "agent" ? row.post : null;
  const title = t ? t.title : p!.topic ?? p!.message.split("\n")[0]!;
  const where = t ? [t.repo + (t.branch ? `@${t.branch}` : ""), t.provider, t.machine] : [p!.repo && p!.repo + (p!.branch ? `@${p!.branch}` : ""), p!.agent, p!.machine];
  const detail = t?.latestMessage ?? (p && p.topic ? p.message.split("\n")[0] : null);
  return (
    <div ref={ref} className="agents-row" data-selected={selected || undefined} data-asleep={row.asleep || undefined} onPointerDown={select}>
      <span className="agents-dot" data-status={status} aria-hidden />
      <button className="agents-open" onFocus={select} onClick={open} aria-label={`${label}: ${title}`}>
        <span className="agents-row-title">{title}</span>
        <span className="agents-row-sub">{where.filter(Boolean).join(" · ")}{detail ? ` — ${detail}` : ""}</span>
      </button>
      <span className="agents-row-end">
        {overlaps.length > 0 && (
          <Tooltip content={overlaps.map((o) => overlapLabel(o, t ? { threadId: t.id } : { postId: p!.id })).join("\n")}>
            <span className="agents-warn" aria-label="Overlap with another agent"><AlertTriangle size={13} strokeWidth={2} /></span>
          </Tooltip>
        )}
        {t?.pullRequests.slice(0, 2).map((pr) => (
          <a key={pr.url} className="agents-pr" href={safeHttp(pr.url) ? pr.url : undefined} onClick={(e) => (e.preventDefault(), openExternal(pr.url))}>#{pr.number}</a>
        ))}
        <span className="agents-status" data-status={status}>{label}</span>
        <span>{ageLabel(row.updatedAt, now)}</span>
      </span>
    </div>
  );
}

export function ProgressSection({ rows, board, now, onOpenThread, onOpenPost, t3Note }: {
  rows: ProgressRow[]; board: BoardState; now: number; onOpenThread: (id: string) => void; onOpenPost: (p: Post) => void; t3Note: string | null;
}) {
  return (
    <Section title="In progress" count={rows.length}>
      {rows.length === 0 && <div className="agents-empty">Nothing running.</div>}
      <div className="agents-list">
        {rows.map((r) => <ProgressRowView key={r.key} row={r} board={board} now={now} onOpenThread={onOpenThread} onOpenPost={onOpenPost} />)}
      </div>
      {t3Note && <div className="agents-notice">{t3Note}</div>}
    </Section>
  );
}

// ---- Updates ------------------------------------------------------------------------

export function UpdatesSection({ groups, now }: { groups: UpdateGroup[]; now: number }) {
  return (
    <Section title="Updates">
      {groups.length === 0 && <div className="agents-empty">Finished work and notes show up here.</div>}
      {groups.map((g) => (
        <div key={g.label} className="agents-update-group">
          <div className="agents-update-label">{g.label}</div>
          {g.items.map((p) => {
            const answer = p.replies.find((r) => r.author.toLowerCase() === YOU);
            const Icon = p.state === "done" ? CheckCircle2 : p.state === "note" ? PencilLine : MessageSquare;
            const who = p.agent.toLowerCase() === YOU ? "You" : p.agent;
            return (
              <div key={p.id} className="agents-row">
                <Icon size={14} className="agents-update-icon" data-state={p.state} aria-hidden />
                <div className="agents-row-main">
                  <span className="agents-row-title">{p.topic ?? p.message.split("\n")[0]}</span>
                  <span className="agents-row-sub">
                    {[who, p.repo, answer ? `you answered “${answer.message}”` : p.resolvedBy === YOU && p.state !== "todo" && p.state !== "note" ? "dismissed" : null].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <span className="agents-row-end">{ageLabel(p.resolvedAt ?? p.createdAt, now)}</span>
              </div>
            );
          })}
        </div>
      ))}
    </Section>
  );
}
