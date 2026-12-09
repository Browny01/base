import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button, Dialog } from "@/design/ui";
import { sendToThread, showThread } from "@/data/agents";
import { toast } from "@/state/toasts";

interface Shown {
  title: string;
  status: string;
  link: string | null;
  messages: Array<{ role: string; text: string }>;
}

/** Reads `t3 thread show --json` defensively: unknown shapes show as "no messages". */
function parse(v: unknown): Shown {
  const o = (v ?? {}) as { thread?: Record<string, unknown>; messages?: unknown[] };
  const t = o.thread ?? {};
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  const link = str(t.link);
  return {
    title: str(t.title) || "Thread",
    status: str(t.status),
    link: /^https:\/\//i.test(link) ? link : null,
    messages: (Array.isArray(o.messages) ? o.messages : [])
      .map((m) => m as Record<string, unknown>)
      .map((m) => ({ role: str(m.role) || "message", text: str(m.text) }))
      .filter((m) => m.text),
  };
}

/** Inline thread inspection plus a follow-up that goes back to that thread (`t3 thread send`). */
export function ThreadDialog({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const load = () => showThread(threadId).then((v) => (setShown(parse(v)), setError(null)), (e) => setError(String(e)));
  useEffect(() => void load(), [threadId]);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      await sendToThread(threadId, text.trim());
      setText("");
      toast({ title: "Sent to the thread", tone: "success", duration: 2500 });
      void load();
    } catch (e) {
      toast({ title: "Couldn't send", description: String(e), tone: "danger" });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={shown?.title ?? "Thread"} className="agents-thread-dialog"
      footer={shown?.link ? <Button size="sm" onClick={() => window.open(shown.link!, "_blank", "noopener,noreferrer")}><ExternalLink strokeWidth={1.75} /> Open in T3</Button> : undefined}>
      <div className="dialog-body">
        {error && <div className="agents-notice">{error}</div>}
        {!shown && !error && <div className="agents-empty">Loading…</div>}
        {shown && (
          <>
            {shown.status && <div className="faint" style={{ fontSize: "var(--text-xs)", marginBottom: "var(--space-2)" }}>Status: {shown.status}</div>}
            <div className="agents-messages">
              {shown.messages.length === 0 && <div className="agents-empty">No messages yet.</div>}
              {shown.messages.map((m, i) => (
                <div key={i}>
                  <div className="agents-message-role">{m.role === "assistant" ? "Agent" : m.role === "user" ? "You" : m.role}</div>
                  <div className="agents-message">{m.text}</div>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="agents-thread-reply">
          <textarea className="input" rows={3} value={text} placeholder="Follow up in this thread… (⌘↵ to send)" aria-label="Follow-up message" maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
            }} />
          <div><Button size="sm" variant="primary" disabled={!text.trim() || sending} onClick={() => void send()}>Send to thread</Button></div>
        </div>
      </div>
    </Dialog>
  );
}
