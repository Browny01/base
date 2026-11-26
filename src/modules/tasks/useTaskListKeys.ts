import { useEffect } from "react";
import type { Id, Priority } from "@/domain/types";
import { getRecord } from "@/data/store";
import { setSelection, useUi } from "@/state/ui";
import { isEditableTarget, isOverlayOpen } from "@/app/shortcuts";
import { deleteTasks, scheduleTask, setPriority } from "./taskActions";

/**
 * Linear-style keyboard handling for any task list: j/k or arrows to move,
 * x/space complete, Enter rename, 0–4 priority, t today, s someday, ⌫ delete.
 */
export function useTaskListKeys(ids: Id[], opts: { active: boolean; onToggle: (id: Id) => void; onEdit: (id: Id) => void; scrollTo?: (index: number) => void }) {
  const { active, onToggle, onEdit, scrollTo } = opts;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target) || isOverlayOpen()) return;
      const sel = useUi.getState().selection;
      const selId = sel?.kind === "task" ? sel.id : null;
      const pos = selId ? ids.indexOf(selId) : -1;
      const move = (d: number) => {
        if (!ids.length) return;
        const next = pos === -1 ? (d > 0 ? 0 : ids.length - 1) : Math.min(ids.length - 1, Math.max(0, pos + d));
        setSelection({ kind: "task", id: ids[next]! });
        if (scrollTo) scrollTo(next);
        else document.querySelector(`[data-task-id="${ids[next]}"]`)?.scrollIntoView({ block: "nearest" });
      };
      const k = e.key;
      if (k === "j" || k === "ArrowDown") return e.preventDefault(), move(1);
      if (k === "k" || k === "ArrowUp") return e.preventDefault(), move(-1);
      if (!selId || pos === -1 || !getRecord("tasks", selId)) return;
      if (k === "x" || k === " ") return e.preventDefault(), onToggle(selId);
      if (k === "Enter") return e.preventDefault(), onEdit(selId);
      if (k === "t") return e.preventDefault(), scheduleTask(selId, "today");
      if (k === "s") return e.preventDefault(), scheduleTask(selId, "someday");
      if (k === "Backspace" || k === "Delete") {
        e.preventDefault();
        const neighbour = ids[pos + 1] ?? ids[pos - 1];
        deleteTasks([selId]);
        if (neighbour) setSelection({ kind: "task", id: neighbour });
        return;
      }
      if (k.length === 1 && "01234".includes(k)) return e.preventDefault(), setPriority(selId, Number(k) as Priority);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ids, active, onToggle, onEdit, scrollTo]);
}
