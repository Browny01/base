import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./design/tokens.css";
import "./design/base.css";
import "./design/components.css";
import "./app/shell/shell.css";
import "./modules/views.css";
import { App } from "./app/App";
import { initData, reloadTable, scheduleAutoBackup, watchCacheWrites } from "./data/store";
import { startSearchIndex } from "./data/search";
import { startReminders } from "./data/reminders";
import { createDefaultAdapter } from "./data";
import { setRecentFilter, watchAppearance } from "./state/ui";
import { getRecord } from "./data/store";
import { startHabitReminders } from "./data/reminders";
import { isTauri } from "./data/tauri";
import { isMac } from "./app/shortcuts";
import { toast } from "./state/toasts";

const t0 = performance.now();
// Desktop macOS uses an overlay title bar; the shell reserves room for the window controls.
if (isTauri() && isMac) document.documentElement.dataset.platform = "mac-desktop";
watchAppearance();

const isCaptureWindow = new URLSearchParams(location.search).has("capture");

if (isCaptureWindow) {
  // The small desktop capture window: only the capture UI, no background services.
  document.documentElement.dataset.window = "capture";
  void Promise.all([initData(createDefaultAdapter()), import("./app/CaptureWindow")]).then(([, m]) => {
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <m.CaptureWindow />
      </StrictMode>,
    );
  });
} else {
  void initData(createDefaultAdapter()).then(() => {
    startSearchIndex();
    if (!isTauri() && new URLSearchParams(location.search).has("page")) {
      void import("./app/pageLinks").then((module) => module.openPageLink()).catch(() => {
        toast({ title: "Couldn’t open the page link", tone: "danger" });
      });
    }
    startReminders();
    startHabitReminders();
    setRecentFilter((r) => r.kind !== "page" || !getRecord("pages", r.id)?.private);
    watchCacheWrites();
    if (import.meta.env.VITE_SUPABASE_URL) void import("./data/cloudSync").then((m) => m.startCloudSync());
    void import("./modules/calendar/CalendarsPanel").then((m) => m.startCalendarSync());
    if (isTauri()) void listenForDesktopEvents();
    scheduleAutoBackup();
    performance.mark("base:data-ready");
    if (import.meta.env.DEV) console.debug(`[base] data ready in ${(performance.now() - t0).toFixed(1)}ms`);
  });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

async function listenForDesktopEvents() {
  const { invoke } = await import("@tauri-apps/api/core");
  const { useUi } = await import("./state/ui");
  await invoke("set_background_mode", { enabled: useUi.getState().runInBackground }).catch(() => {});
  const { listen } = await import("@tauri-apps/api/event");
  const { openCapture } = await import("./app/actions");
  // Fallback when the capture window can't be created.
  await listen("base://capture", () => openCapture());
  // The capture window wrote to the database; pick up the new capture.
  await listen("base://captured", () => {
    void reloadTable("captures");
    toast({ title: "Captured to Inbox", duration: 2500 });
  });
}
