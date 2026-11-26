import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./design/tokens.css";
import "./design/base.css";
import "./design/components.css";
import "./app/shell/shell.css";
import "./modules/views.css";
import { App } from "./app/App";
import { initData, scheduleAutoBackup } from "./data/store";
import { startSearchIndex } from "./data/search";
import { createDefaultAdapter } from "./data";
import { watchAppearance } from "./state/ui";

import { isTauri } from "./data/tauri";
import { isMac } from "./app/shortcuts";

const t0 = performance.now();
// Desktop macOS uses an overlay title bar; the shell reserves room for the window controls.
if (isTauri() && isMac) document.documentElement.dataset.platform = "mac-desktop";
watchAppearance();
void initData(createDefaultAdapter()).then(() => {
  startSearchIndex();
  if (isTauri()) void listenForDesktopCapture();
  scheduleAutoBackup();
  performance.mark("base:data-ready");
  if (import.meta.env.DEV) console.debug(`[base] data ready in ${(performance.now() - t0).toFixed(1)}ms`);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/** The desktop shell emits this when `base --capture` runs or the global shortcut fires. */
async function listenForDesktopCapture() {
  const { listen } = await import("@tauri-apps/api/event");
  const { openCapture } = await import("./app/actions");
  await listen("base://capture", () => openCapture());
  const { invoke } = await import("@tauri-apps/api/core");
  if (await invoke<boolean>("take_pending_capture")) openCapture();
}
