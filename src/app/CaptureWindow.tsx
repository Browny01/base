import { useEffect, useRef, useState } from "react";
import { Kbd, Segmented } from "@/design/ui";
import { createCapture, flushWrites, switchWorkspace, useData } from "@/data/store";
import type { CaptureKind } from "@/domain/types";

const KINDS: Array<{ value: CaptureKind; label: string }> = [
  { value: "note", label: "Note" },
  { value: "task", label: "Task" },
  { value: "idea", label: "Idea" },
  { value: "link", label: "Link" },
];

async function done(saved: boolean) {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("capture_done", { saved });
}

/** Desktop quick-capture window (`base --capture`). Enter saves, Esc dismisses. */
export function CaptureWindow() {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<CaptureKind>("note");
  const ref = useRef<HTMLTextAreaElement>(null);
  const ws = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));

  useEffect(() => {
    ref.current?.focus();
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("base://capture-shown", () => {
        // Follow the workspace last used in the main window.
        try {
          const last = localStorage.getItem("base.lastWorkspace");
          if (last && last !== useData.getState().activeWorkspaceId) void switchWorkspace(last);
        } catch {
          /* ignore */
        }
        setText("");
        ref.current?.focus();
      }).then((u) => (unlisten = u)),
    );
    const onBlur = () => void done(false);
    window.addEventListener("blur", onBlur);
    return () => {
      unlisten?.();
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const save = async () => {
    const value = text.trim();
    if (!value) return;
    createCapture(value, kind === "note" && /^https?:\/\/\S+$/.test(value) ? "link" : kind);
    await flushWrites();
    setText("");
    await done(true);
  };

  return (
    <div className="capture-window" data-tauri-drag-region>
      <textarea
        ref={ref}
        className="capture-text"
        placeholder={`Capture to ${ws?.name ?? "Inbox"}…`}
        value={text}
        rows={3}
        aria-label="Capture text"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            void done(false);
          } else if (e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            const i = KINDS.findIndex((x) => x.value === kind);
            setKind(KINDS[(i + 1) % KINDS.length]!.value);
          }
        }}
      />
      <div className="capture-foot" data-tauri-drag-region>
        <Segmented label="Capture type" value={kind} options={KINDS} onChange={setKind} />
        <span className="hint"><Kbd keys="enter" /> save · <Kbd keys="escape" /> dismiss</span>
      </div>
    </div>
  );
}
