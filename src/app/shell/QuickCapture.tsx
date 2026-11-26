import { useRef, useState } from "react";
import { Dialog, Kbd, Segmented, Button } from "@/design/ui";
import { useUi, navigate } from "@/state/ui";
import { createCapture } from "@/data/store";
import { toast } from "@/state/toasts";
import type { CaptureKind } from "@/domain/types";

const KINDS: Array<{ value: CaptureKind; label: string }> = [
  { value: "note", label: "Note" },
  { value: "task", label: "Task" },
  { value: "idea", label: "Idea" },
  { value: "link", label: "Link" },
];

/** Lightweight capture: one field, Enter to save, never leaves the current view. */
export function QuickCapture() {
  const open = useUi((s) => s.captureOpen);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<CaptureKind>("note");
  const ref = useRef<HTMLTextAreaElement>(null);
  const close = () => useUi.setState({ captureOpen: false });

  const save = () => {
    const value = text.trim();
    if (!value) return;
    const k: CaptureKind = kind === "note" && /^https?:\/\/\S+$/.test(value) ? "link" : kind;
    createCapture(value, k);
    setText("");
    // Release focus now so keys typed during the exit animation reach the app.
    ref.current?.blur();
    close();
    toast({
      title: "Captured to Inbox",
      description: value.length > 60 ? value.slice(0, 60) + "…" : value,
      action: { label: "View", run: () => navigate({ kind: "inbox" }) },
      duration: 3500,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => useUi.setState({ captureOpen: o })} title="Quick capture" hideHeader className="capture" initialFocus={() => ref.current}>
      <textarea
        ref={ref}
        className="capture-text"
        placeholder="Capture a thought, task or link…"
        value={text}
        rows={3}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            save();
          } else if (e.key === "Tab" && !e.shiftKey && !text.includes("\t")) {
            e.preventDefault();
            const i = KINDS.findIndex((x) => x.value === kind);
            setKind(KINDS[(i + 1) % KINDS.length]!.value);
          }
        }}
        aria-label="Capture text"
      />
      <div className="capture-foot">
        <Segmented label="Capture type" value={kind} options={KINDS} onChange={setKind} />
        <span className="hint">
          <Kbd keys="shift+enter" /> new line
        </span>
        <Button variant="primary" size="sm" onClick={save} disabled={!text.trim()}>
          Capture <Kbd keys="enter" />
        </Button>
      </div>
    </Dialog>
  );
}
