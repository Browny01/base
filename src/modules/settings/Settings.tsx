import { WorkspaceIconControl } from "./WorkspaceIconControl";
import { WorkspaceMark } from "@/app/shell/WorkspaceMark";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import { Button, Kbd, Segmented, Switch, cx } from "@/design/ui";
import {
  useUi, setAppearance, toggleModuleHidden, navigate, DEFAULT_SECTIONS,
  type Density, type MotionPref, type TextSize, type ThemePref,
} from "@/state/ui";
import {
  useData, updateWorkspace, generateTestData, generateTestDatabase, generateTestFinance, removeTestData, switchWorkspace, createWorkspace,
  createBackup, listBackups, deleteBackup, restoreBackup, importBackupJson,
} from "@/data/store";
import type { BackupMeta } from "@/domain/types";
import { formatRelativeTime } from "@/domain/dates";
import { MODULES } from "@/app/modules";
import { isTauri } from "@/data/tauri";
import { SHORTCUTS } from "@/app/shortcuts";
import { downloadExport, openShortcuts } from "@/app/actions";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { toast } from "@/state/toasts";
import { AccountSync } from "./AccountSync";

const PortabilitySettings = lazy(() => import("../connectivity/Connectivity").then((module) => ({ default: module.PortabilitySettings })));
const ConnectivitySettings = lazy(() => import("../connectivity/Connectivity").then((module) => ({ default: module.ConnectivitySettings })));
import { AgentsSettings } from "@/modules/agents/AgentsSettings";

const SECTIONS = [
  { id: "appearance", label: "Appearance" },
  { id: "account", label: "Account & sync" },
  { id: "workspaces", label: "Workspaces" },
  { id: "sidebar", label: "Sidebar" },
  { id: "planning", label: "Planning" },
  { id: "journal", label: "Journal" },
  { id: "agents", label: "Agents" },
  { id: "keyboard", label: "Keyboard" },
  { id: "portability", label: "Import & export" },
  { id: "integrations", label: "Integrations" },
  { id: "data", label: "Data & storage" },
  { id: "about", label: "About" },
];

const ACCENTS = ["#5e7cf0", "#7a68e0", "#c2569b", "#d4504a", "#d9822b", "#c9a227", "#2fa57a", "#3497b8", "#7c7c86"];

function Row({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="grow">
        <div className="settings-label">{label}</div>
        {description && <div className="settings-desc">{description}</div>}
      </div>
      <div className="settings-control">{children}</div>
    </div>
  );
}

function Appearance() {
  const a = useUi((s) => s.appearance);
  return (
    <>
      <h2 className="settings-h">Appearance</h2>
      <div className="settings-group">
        <Row label="Theme" description="System follows your operating system setting.">
          <Segmented<ThemePref> label="Theme" value={a.theme} onChange={(theme) => setAppearance({ theme })}
            options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
        </Row>
        <Row label="Accent colour" description="Used for selection, focus and primary actions.">
          <div className="swatches" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((c) => (
              <button key={c} role="radio" aria-checked={a.accent === c} aria-label={c} className="swatch" style={{ background: c }} onClick={() => setAppearance({ accent: c })}>
                {a.accent === c && <Check size={12} strokeWidth={3} />}
              </button>
            ))}
            <label className={cx("swatch swatch-custom", !ACCENTS.includes(a.accent) && "is-custom")} style={!ACCENTS.includes(a.accent) ? { background: a.accent } : undefined} title="Custom colour">
              <Plus size={12} strokeWidth={2.5} />
              <input type="color" value={a.accent} onChange={(e) => setAppearance({ accent: e.target.value })} aria-label="Custom accent colour" />
            </label>
          </div>
        </Row>
        <Row label="Interface density" description="Row height and spacing in lists and menus.">
          <Segmented<Density> label="Density" value={a.density} onChange={(density) => setAppearance({ density })}
            options={[{ value: "compact", label: "Compact" }, { value: "default", label: "Default" }, { value: "comfortable", label: "Comfortable" }]} />
        </Row>
        <Row label="Text size">
          <Segmented<TextSize> label="Text size" value={a.textSize} onChange={(textSize) => setAppearance({ textSize })}
            options={[{ value: "small", label: "Small" }, { value: "default", label: "Default" }, { value: "large", label: "Large" }, { value: "xlarge", label: "Larger" }]} />
        </Row>
        <Row label="Motion" description="Reduced removes non-essential animation. System follows your OS preference.">
          <Segmented<MotionPref> label="Motion" value={a.motion} onChange={(motion) => setAppearance({ motion })}
            options={[{ value: "system", label: "System" }, { value: "reduced", label: "Reduced" }, { value: "full", label: "Full" }]} />
        </Row>
      </div>
    </>
  );
}

function Workspaces() {
  const workspaces = useData((s) => s.workspaces);
  const active = useData((s) => s.activeWorkspaceId);
  const [name, setName] = useState("");
  return (
    <>
      <h2 className="settings-h">Workspaces</h2>
      <p className="settings-intro">Each workspace is independent: its own pages, tasks and inbox. Switch with the menu at the top of the sidebar.</p>
      <div className="settings-group">
        {workspaces.map((w) => (
          <div key={w.id} className="settings-row">
            <WorkspaceMark workspace={w} />
            <input
              className="input"
              style={{ maxWidth: 280 }}
              defaultValue={w.name}
              aria-label={`Rename ${w.name}`}
              onBlur={(e) => e.target.value.trim() && e.target.value !== w.name && void updateWorkspace(w.id, { name: e.target.value.trim() })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
            <div className="settings-control">
              <WorkspaceIconControl workspace={w} />
              {w.id === active ? <span className="chip" data-tone="accent">Current</span> : <Button size="sm" onClick={() => void switchWorkspace(w.id)}>Switch</Button>}
            </div>
          </div>
        ))}
        <div className="settings-row">
          <input className="input" style={{ maxWidth: 280 }} placeholder="New workspace name" value={name} onChange={(e) => setName(e.target.value)} aria-label="New workspace name"
            onKeyDown={async (e) => { if (e.key === "Enter" && name.trim()) { await createWorkspace(name); setName(""); } }} />
          <div className="settings-control">
            <Button size="sm" variant="secondary" disabled={!name.trim()} onClick={async () => { await createWorkspace(name); setName(""); }}>
              <Plus strokeWidth={1.75} /> Add workspace
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function PlanningSettings() {
  const wh = useUi((s) => s.workHours);
  const bg = useUi((s) => s.runInBackground);
  const set = (patch: Partial<typeof wh>) => useUi.setState({ workHours: { ...wh, ...patch } });
  return (
    <>
      <h2 className="settings-h">Planning</h2>
      <p className="settings-intro">The Planner compares estimated work with the free time left in these hours after your meetings.</p>
      <div className="settings-group">
        <Row label="Working hours">
          <input type="time" className="input" style={{ width: 110 }} value={toTime(wh.start)} onChange={(e) => set({ start: fromTime(e.target.value) })} aria-label="Start of working day" />
          <span className="faint">–</span>
          <input type="time" className="input" style={{ width: 110 }} value={toTime(wh.end)} onChange={(e) => set({ end: fromTime(e.target.value) })} aria-label="End of working day" />
        </Row>
        {isTauri() && (
          <Row label="Keep running in the background" description="Closing the window hides Base to the tray, so reminders and focus timers still fire. Quit from the tray menu.">
            <Switch checked={bg} label="Keep running in the background" onChange={(v) => {
              useUi.setState({ runInBackground: v });
              void import("@tauri-apps/api/core").then((c) => c.invoke("set_background_mode", { enabled: v }));
            }} />
          </Row>
        )}
        <Row label="Working days">
          <div className="segmented" role="group" aria-label="Working days">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button key={d} type="button" aria-pressed={wh.days.includes(d)} onClick={() => set({ days: wh.days.includes(d) ? wh.days.filter((x) => x !== d) : [...wh.days, d] })}>
                {WEEKDAY_NAMES[d]}
              </button>
            ))}
          </div>
        </Row>
      </div>
    </>
  );
}

function JournalSettings() {
  const prompts = useUi((s) => s.journalPrompts);
  const blur = useUi((s) => s.blurPrivate);
  const priv = useUi((s) => s.privateByDefault);
  const [text, setText] = useState(prompts.join("\n"));
  return (
    <>
      <h2 className="settings-h">Journal</h2>
      <p className="settings-intro">
        Private entries are kept out of search, the command palette, recents and Home, and their previews are blurred.
        They are stored like the rest of your data and are not encrypted.
      </p>
      <div className="settings-group">
        <Row label="New entries are private" description="You can change it per entry.">
          <Switch checked={priv} label="New entries are private" onChange={(v) => useUi.setState({ privateByDefault: v })} />
        </Row>
        <Row label="Blur private previews" description="Show private entries' text only when you hover or open them.">
          <Switch checked={blur} label="Blur private previews" onChange={(v) => useUi.setState({ blurPrivate: v })} />
        </Row>
      </div>
      <h3 className="settings-h" style={{ fontSize: "var(--text-md)", marginTop: "var(--space-6)" }}>Daily prompts</h3>
      <p className="settings-intro">One prompt per line. Home and new entries show a different one each day. Leave empty to use the built-in prompts.</p>
      <textarea
        className="input settings-textarea"
        rows={8}
        value={text}
        aria-label="Journal prompts"
        placeholder="What would make today a good day?"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => useUi.setState({ journalPrompts: text.split("\n").map((l) => l.trim()).filter(Boolean) })}
      />
    </>
  );
}

function SidebarSettings() {
  const hidden = useUi((s) => s.hiddenModules);
  return (
    <>
      <h2 className="settings-h">Sidebar</h2>
      <p className="settings-intro">Hide modules you don't use. Right-click a section heading to reorder it.</p>
      <div className="settings-group">
        {MODULES.map((m) => (
          <Row key={m.id} label={m.label} description={m.phase ? `Planned for phase ${m.phase}` : m.description}>
            <Switch checked={!hidden.includes(m.id)} label={`Show ${m.label}`} onChange={() => toggleModuleHidden(m.id)} />
          </Row>
        ))}
        <Row label="Section order" description="Restore Pinned, Pages, Modules, Recent.">
          <Button size="sm" onClick={() => useUi.setState({ sectionOrder: DEFAULT_SECTIONS, collapsedSections: [] })}>Reset</Button>
        </Row>
      </div>
    </>
  );
}

function Keyboard() {
  return (
    <>
      <h2 className="settings-h">Keyboard</h2>
      <p className="settings-intro">
        Press <Kbd keys="?" /> anywhere to see this list. <Button size="sm" onClick={openShortcuts}>Open reference</Button>
      </p>
      <div className="settings-group">
        {SHORTCUTS.slice(0, 22).map((s) => (
          <Row key={s.id} label={s.label}>
            <span style={{ display: "flex", gap: 6 }}>{s.keys.slice(0, 2).map((k) => <Kbd key={k} keys={k} />)}</span>
          </Row>
        ))}
      </div>
    </>
  );
}

function DataSettings() {
  const kind = useData((s) => s.adapterKind);
  const tables = useData((s) => s.tables);
  const v = useData((s) => s.versions);
  const [busy, setBusy] = useState<string | null>(null);
  const counts = useMemo(
    () => ({ tasks: tables.tasks.size, pages: tables.pages.size, captures: tables.captures.size, dbRecords: tables.dbRecords.size }),
    [tables, v.tasks, v.pages, v.captures, v.dbRecords],
  );
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    const t0 = performance.now();
    try {
      await fn();
      toast({ title: `${label} finished`, description: `${Math.round(performance.now() - t0)} ms`, tone: "success" });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <h2 className="settings-h">Data & storage</h2>
      <p className="settings-intro">
        Everything is stored on this device{kind === "sqlite" ? " in a SQLite database" : " in this browser's IndexedDB"}. Base makes no network requests.
      </p>
      <div className="settings-group">
        <Row label="Storage engine">
          <span className="chip">{kind === "sqlite" ? "SQLite (desktop)" : kind === "indexeddb" ? "IndexedDB (browser)" : "Memory"}</span>
        </Row>
        <Row label="Records in this workspace">
          <span className="muted tabular">{counts.tasks.toLocaleString()} tasks · {counts.pages.toLocaleString()} pages · {counts.captures.toLocaleString()} captures · {counts.dbRecords.toLocaleString()} database records</span>
        </Row>
        <Row label="Export workspace" description="Full JSON export, including deleted items. Keep it as a backup.">
          <Button size="sm" variant="secondary" onClick={downloadExport}>Export JSON</Button>
        </Row>
      </div>
      <Backups />
      <h3 className="settings-h3">Developer</h3>
      <div className="settings-group">
        <Row label="Generate a large workspace" description="Adds 50,000 tasks and 10,000 pages prefixed with [test] for performance testing.">
          <Button size="sm" disabled={!!busy} onClick={() => run("Generate test data", () => generateTestData(50_000, 10_000))}>
            {busy === "Generate test data" ? "Generating…" : "Generate"}
          </Button>
        </Row>
        <Row label="Generate a large database" description="Adds a [test] Orders database with 100,000 records and a formula column.">
          <Button size="sm" disabled={!!busy} onClick={() => run("Generate test database", async () => void (await generateTestDatabase(100_000)))}>
            {busy === "Generate test database" ? "Generating…" : "Generate"}
          </Button>
        </Row>
        <Row label="Generate large finances" description="Adds a [test] Account with 50,000 transactions.">
          <Button size="sm" disabled={!!busy} onClick={() => run("Generate test finance", async () => void (await generateTestFinance(50_000)))}>
            {busy === "Generate test finance" ? "Generating…" : "Generate"}
          </Button>
        </Row>
        <Row label="Remove test data" description="Deletes every [test] record in this workspace.">
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run("Remove test data", removeTestData)}>
            {busy === "Remove test data" ? "Removing…" : "Remove"}
          </Button>
        </Row>
      </div>
    </>
  );
}

const fmtBytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const REASON = { auto: "Automatic", manual: "Manual", "pre-restore": "Before restore" } as const;

function Backups() {
  const [rows, setRows] = useState<BackupMeta[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void listBackups().then(setRows);
  useEffect(refresh, []);

  const restored = async (p: Promise<{ name: string; id: string }[]>) => {
    setBusy(true);
    try {
      const ws = await p;
      if (ws[0]) await switchWorkspace(ws[0].id);
      toast({ title: `Restored ${ws.length} workspace${ws.length === 1 ? "" : "s"}`, description: ws.map((w) => w.name).join(", "), tone: "success" });
    } catch (err) {
      toast({ title: "Restore failed", description: String((err as Error).message ?? err), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const importFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (f) await restored(f.text().then((t) => importBackupJson(t, "imported")));
    };
    input.click();
  };

  return (
    <>
      <h3 className="settings-h3">Backups</h3>
      <p className="settings-intro">
        Base snapshots every workspace once a day and keeps the last 10. Restoring never overwrites anything: the backup comes back as new workspaces alongside your current ones.
      </p>
      <div className="settings-group">
        <Row label="Back up now" description="Snapshot of all workspaces, stored on this device.">
          <Button size="sm" variant="secondary" disabled={busy} onClick={async () => {
            setBusy(true);
            const m = await createBackup("manual").finally(() => setBusy(false));
            toast({ title: "Backup created", description: `${m.records.toLocaleString()} records · ${fmtBytes(m.bytes)}`, tone: "success" });
            refresh();
          }}>Back up now</Button>
        </Row>
        <Row label="Import from file" description="A Base export or backup (.json). Imported as new workspaces.">
          <Button size="sm" disabled={busy} onClick={importFile}>Choose file…</Button>
        </Row>
        {rows?.map((b) => (
          <div key={b.id} className="settings-row" data-testid="backup-row">
            <div className="grow">
              <div className="settings-label">{new Date(b.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</div>
              <div className="settings-desc">
                {REASON[b.reason]} · {formatRelativeTime(b.createdAt)} · {b.workspaces} workspace{b.workspaces === 1 ? "" : "s"} · {b.records.toLocaleString()} records · {fmtBytes(b.bytes)}
              </div>
            </div>
            <div className="settings-control">
              <Button size="sm" disabled={busy} onClick={() => restored(restoreBackup(b.id))}>Restore</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { await deleteBackup(b.id); refresh(); }}>Delete</Button>
            </div>
          </div>
        ))}
        {rows && !rows.length && <Row label="No backups yet" description="The first automatic backup is taken shortly after launch."><span /></Row>}
      </div>
    </>
  );
}

function About() {
  return (
    <>
      <h2 className="settings-h">About Base</h2>
      <div className="settings-group">
        <Row label="Version"><span className="muted mono">{__APP_VERSION__}</span></Row>
        <Row label="Data"><span className="muted">Local-first with optional account sync. No telemetry.</span></Row>
      </div>
    </>
  );
}

export default function SettingsView({ section = "appearance", scrollKey }: { section?: string; scrollKey: string }) {
  const body: Record<string, ReactNode> = {
    appearance: <Appearance />,
    account: <AccountSync />,
    workspaces: <Workspaces />,
    sidebar: <SidebarSettings />,
    planning: <PlanningSettings />,
    journal: <JournalSettings />,
    agents: <AgentsSettings />,
    keyboard: <Keyboard />,
    data: <DataSettings />,
    portability: <Suspense fallback={null}><PortabilitySettings /></Suspense>,
    integrations: <Suspense fallback={null}><ConnectivitySettings /></Suspense>,
    about: <About />,
  };
  return (
    <>
      <PaneHeader />
      <PaneBody scrollKey={scrollKey}>
        <div className="settings">
          <nav className="settings-nav" aria-label="Settings sections">
            {SECTIONS.map((s) => (
              <button key={s.id} className="nav-item" aria-current={s.id === section ? "page" : undefined} onClick={() => navigate({ kind: "settings", section: s.id })}>
                {s.label}
              </button>
            ))}
          </nav>
          <div className="settings-content">{body[section] ?? body.appearance}</div>
        </div>
      </PaneBody>
    </>
  );
}
