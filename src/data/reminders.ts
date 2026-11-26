import { useData } from "./store";
import { notify } from "./platform";
import { toast } from "@/state/toasts";
import { navigate, setSelection, useUi } from "@/state/ui";
import { isTaskOpen } from "@/domain/types";

/**
 * Task reminders. One timer for the next due reminder, re-planned when tasks
 * change. Reminders that came due while Base was closed (up to 12 h ago) fire
 * on launch. Fires only while Base is running.
 */
const FIRED_KEY = "base.firedReminders";
const MISSED_WINDOW = 12 * 3600_000;
const MAX_DELAY = 2 ** 31 - 1;

let timer: ReturnType<typeof setTimeout> | undefined;
let fired = new Set<string>();

function loadFired() {
  try {
    fired = new Set(JSON.parse(localStorage.getItem(FIRED_KEY) ?? "[]") as string[]);
  } catch {
    fired = new Set();
  }
}
function saveFired() {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify([...fired].slice(-500)));
  } catch {
    /* ignore */
  }
}

function plan() {
  clearTimeout(timer);
  const now = Date.now();
  let next = Infinity;
  const due: Array<{ id: string; title: string; key: string }> = [];
  for (const t of useData.getState().tables.tasks.values()) {
    if (!t.remindAt || t.deletedAt || !isTaskOpen(t)) continue;
    const key = `${t.id}:${t.remindAt}`;
    if (fired.has(key)) continue;
    if (t.remindAt <= now) {
      if (now - t.remindAt < MISSED_WINDOW) due.push({ id: t.id, title: t.title, key });
    } else next = Math.min(next, t.remindAt);
  }
  for (const d of due) {
    fired.add(d.key);
    void notify("Reminder", d.title);
    toast({
      title: d.title,
      description: "Reminder",
      duration: 15_000,
      action: { label: "Open", run: () => (navigate({ kind: "tasks", view: "today" }), setSelection({ kind: "task", id: d.id }), useUi.setState({ inspectorOpen: true })) },
    });
  }
  if (due.length) saveFired();
  if (next < Infinity) timer = setTimeout(plan, Math.min(MAX_DELAY, next - now + 50));
}

export function startReminders() {
  loadFired();
  let last = -1;
  useData.subscribe((s) => {
    if (s.versions.tasks !== last) {
      last = s.versions.tasks;
      plan();
    }
  });
  plan();
}
