import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import katex from "katex";
import { Button, Dialog } from "@/design/ui";

/** Edits a maths node's LaTeX with a live preview. Opened by clicking a formula. */
interface MathEdit {
  open: boolean;
  latex: string;
  display: boolean;
  apply: ((latex: string) => void) | null;
}
export const useMathEdit = create<MathEdit>(() => ({ open: false, latex: "", display: true, apply: null }));

export function editMath(latex: string, display: boolean, apply: (latex: string) => void) {
  useMathEdit.setState({ open: true, latex, display, apply });
}

export function MathDialog() {
  const { open, latex, display, apply } = useMathEdit();
  const [value, setValue] = useState(latex);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setValue(latex), [latex, open]);
  const preview = useMemo(() => {
    try {
      return { html: katex.renderToString(value || "\;", { displayMode: display, throwOnError: true }), error: null };
    } catch (e) {
      return { html: "", error: (e as Error).message.replace(/^KaTeX parse error: /, "") };
    }
  }, [value, display]);
  const close = () => useMathEdit.setState({ open: false, apply: null });
  const save = () => {
    apply?.(value.trim());
    close();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={display ? "Equation" : "Inline formula"}
      initialFocus={() => ref.current}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!!preview.error || !value.trim()}>Done</Button>
        </>
      }
    >
      <div className="dialog-body math-dialog">
        <textarea
          ref={ref}
          className="input mono math-input"
          value={value}
          rows={3}
          spellCheck={false}
          aria-label="LaTeX"
          placeholder="e.g. E = mc^2"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              if (!preview.error) save();
            }
          }}
        />
        <div className="math-preview" aria-live="polite">
          {preview.error ? <span className="math-error">{preview.error}</span> : <span dangerouslySetInnerHTML={{ __html: preview.html }} />}
        </div>
      </div>
    </Dialog>
  );
}
