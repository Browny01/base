import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/design/ui";
import { createPage, createTask, exportCalendarIcs, getRecord, patchRecord, removeSubscription, savePageDoc, useData } from "@/data/store";
import { isTauri } from "@/data/tauri";
import { textToDoc } from "@/domain/doc";
import type { ExternalCalendar } from "@/domain/types";
import { addConnectedCalendar, setCalendarCredentials, syncConnectedCalendar } from "./calendars";
import { exportPackage, importFiles, importLegacyDesktop, type MigrationReport } from "./portability";

const mac = isTauri() && /Mac/.test(navigator.platform);
const errorMessage = (err: unknown) => err instanceof Error ? err.message : String(err);

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="connect-field"><span>{label}</span>{children}</label>;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PortabilitySettings() {
  const documents = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<MigrationReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [legacy, setLegacy] = useState(false);
  const name = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.name ?? "Workspace");
  const fileName = name.replace(/[^\p{L}\p{N} _-]+/gu, "_").slice(0, 80) || "Workspace";

  async function run(work: () => Promise<void>) {
    setBusy(true); setReport(null); setError("");
    try { await work(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  const onFiles = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length) void run(async () => setReport(await importFiles(files)));
  };

  return <>
    <h2 className="settings-h">Import & export</h2>
    <div className="settings-group">
      <div className="settings-row">
        <div className="grow">
          <div className="settings-label">Import files</div>
          <div className="settings-desc">Notion Markdown & CSV exports, Obsidian folders, Markdown, CSV, ICS, vCard, and Base archives.</div>
        </div>
        <div className="settings-control">
          <input type="file" hidden multiple ref={documents} onChange={(event) => onFiles(event.currentTarget)} />
          <input type="file" hidden multiple ref={(node) => { folder.current = node; node?.setAttribute("webkitdirectory", ""); }} onChange={(event) => onFiles(event.currentTarget)} />
          <Button size="sm" disabled={busy} onClick={() => documents.current?.click()}>Choose files</Button>
          <Button size="sm" disabled={busy} onClick={() => folder.current?.click()}>Choose folder</Button>
        </div>
      </div>
      {isTauri() && <div className="settings-row">
        <div className="grow">
          <div className="settings-label">Legacy Base</div>
          <div className="settings-desc">{legacy ? "Copies supported records into new workspaces and reports omitted data." : "Import the previous desktop app’s local database."}</div>
        </div>
        <Button size="sm" disabled={busy} onClick={() => {
          if (!legacy) { setLegacy(true); return; }
          setLegacy(false);
          void run(async () => setReport(await importLegacyDesktop()));
        }}>{legacy ? "Copy to new workspaces" : "Review legacy import"}</Button>
      </div>}
      <div className="settings-row">
        <div className="grow">
          <div className="settings-label">Export {name}</div>
          <div className="settings-desc">A ZIP with Base JSON, Markdown pages and attached files. Private entries are included.</div>
        </div>
        <div className="settings-control">
          <Button size="sm" disabled={busy} onClick={() => void run(async () => download(await exportPackage(), fileName + ".base.zip"))}>Export ZIP</Button>
          <Button size="sm" disabled={busy} onClick={() => download(new Blob([exportCalendarIcs()], { type: "text/calendar" }), fileName + ".ics")}>Export ICS</Button>
        </div>
      </div>
    </div>
    {busy && <p className="connect-status" role="status">Working with the selected files…</p>}
    {report && <div className="connect-status" role="status">
      <strong>{report.imported} items imported.</strong>
      {report.warnings.length > 0 && <details open>
        <summary>{report.warnings.length} import warnings</summary>
        <ul>{report.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        <Button size="sm" onClick={() => download(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), "base-import-report.json")}>Save report</Button>
      </details>}
    </div>}
    {error && <p className="connect-status" role="alert">{error}</p>}
  </>;
}

function CalendarConnectionFields({ calendar, done }: { calendar?: ExternalCalendar; done: (message: string) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [provider, setProvider] = useState<"caldav" | "google">(calendar?.provider ?? "caldav");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const { name, ...profile } = fields;
    setBusy(true); setError("");
    try {
      if (calendar) await setCalendarCredentials(calendar, profile);
      else await addConnectedCalendar(name?.trim() || (provider === "google" ? "Google Calendar" : "CalDAV"), provider, profile);
      form.current?.reset();
      done("Calendar credentials saved. Select Sync to connect.");
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <form className="connect-form settings-group" onSubmit={submit} ref={form}>
    {!calendar && <Field label="Provider">
      <select className="input" value={provider} onChange={(event) => setProvider(event.target.value as typeof provider)}>
        <option value="caldav">CalDAV</option><option value="google">Google Calendar</option>
      </select>
    </Field>}
    {!calendar && <Field label="Calendar name"><input className="input" name="name" placeholder="Work calendar" /></Field>}
    {provider === "caldav" ? <>
      <Field label="Calendar collection URL"><input className="input" type="url" name="endpoint" required placeholder="https://calendar.example.com/calendars/work/" /></Field>
      <Field label="Username"><input className="input" name="username" autoComplete="username" required /></Field>
      <Field label="App password"><input className="input" name="password" type="password" autoComplete="off" required /></Field>
    </> : <>
      <Field label="Google calendar ID"><input className="input" name="calendar" defaultValue="primary" required /></Field>
      <Field label="OAuth client ID"><input className="input" name="clientId" required /></Field>
      <Field label="OAuth client secret"><input className="input" name="clientSecret" type="password" autoComplete="off" required /></Field>
      <Field label="OAuth refresh token"><input className="input" name="refreshToken" type="password" autoComplete="off" required /></Field>
      <p className="settings-desc">Use your own Google OAuth client and an offline grant with calendar.events access.</p>
    </>}
    <div className="connect-actions"><Button size="sm" type="submit" disabled={busy} variant="secondary">Save connection</Button></div>
    {error && <p role="alert" className="connect-status">{error}</p>}
  </form>;
}

function CalendarSettings() {
  const calendars = useData((s) => s.tables.calendars);
  useData((s) => s.versions.calendars);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleteAllowed, setDeleteAllowed] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [disconnect, setDisconnect] = useState<string | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [review, setReview] = useState<string | null>(null);
  const connected = [...calendars.values()].filter((calendar) => calendar.provider && !calendar.deletedAt);

  async function sync(id: string, preferProvider = false) {
    setRunning(id);
    setMessages([]);
    try {
      const warnings = await syncConnectedCalendar(id, deleteAllowed, preferProvider);
      setMessages(warnings.length ? warnings : ["Calendar synced."]);
      setReview(warnings.length ? id : null);
      setDeleteAllowed(false);
    } catch (error) { setMessages([errorMessage(error)]); }
    finally { setRunning(null); }
  }

  return <>
    <h3 className="settings-h3">External calendars</h3>
    <p className="settings-intro">Use Calendar for read-only ICS subscriptions. Connect Google Calendar or CalDAV to sync edits to single events.</p>
    {!mac ? <p className="connect-status">Provider credentials are stored in macOS Keychain.</p> : <>
      <div className="settings-group">
        {connected.map((calendar) => <div className="settings-row" key={calendar.id}>
          <div className="grow">
            <div className="settings-label">{calendar.name}</div>
            <div className="settings-desc">{calendar.lastSyncedAt ? `Last sync ${new Date(calendar.lastSyncedAt).toLocaleString()}` : "Ready for first sync"}</div>
          </div>
          <div className="settings-control">
            <Button size="sm" disabled={!!running} onClick={() => setEditing(editing === calendar.id ? null : calendar.id)}>Credentials</Button>
            <Button size="sm" disabled={!!running} onClick={() => void sync(calendar.id)}>{running === calendar.id ? "Syncing…" : "Sync"}</Button>
            <Button size="sm" variant="ghost" disabled={!!running} onClick={async () => {
              if (disconnect !== calendar.id) { setDisconnect(calendar.id); return; }
              try {
                await invoke("connectivity_forget", { id: calendar.id });
                if (getRecord("calendars", calendar.id)) removeSubscription(calendar.id);
                setDisconnect(null);
              } catch (error) { setMessages([errorMessage(error)]); }
            }}>{disconnect === calendar.id ? "Remove local calendar" : "Disconnect"}</Button>
          </div>
        </div>)}
        <div className="settings-row">
          <div className="grow">
            <div className="settings-label">Calendar connections</div>
            <div className="settings-desc">Recurring events and meetings with attendees are read-only.</div>
          </div>
          <Button size="sm" onClick={() => setEditing(editing === "new" ? null : "new")}>Connect calendar</Button>
        </div>
      </div>
      {editing && <CalendarConnectionFields key={editing} calendar={connected.find((calendar) => calendar.id === editing)} done={(message) => { setEditing(null); setMessages([message]); }} />}
      {!!connected.length && <label className="connect-check"><input type="checkbox" checked={deleteAllowed} onChange={(event) => setDeleteAllowed(event.target.checked)} /> Apply Base event deletions to the provider on the next sync</label>}
      {!!messages.length && <div className="connect-status" role="status">
        <ul>{messages.map((message, index) => <li key={index}>{message}</li>)}</ul>
        {review && <Button size="sm" disabled={!!running} onClick={() => void sync(review, true)}>Use provider versions for conflicts</Button>}
      </div>}
    </>}
  </>;
}

const providers = {
  openai: { label: "OpenAI", endpoint: "https://api.openai.com/v1/chat/completions" },
  anthropic: { label: "Anthropic", endpoint: "https://api.anthropic.com/v1/messages" },
  openrouter: { label: "OpenRouter", endpoint: "https://openrouter.ai/api/v1/chat/completions" },
  ollama: { label: "Ollama", endpoint: "http://127.0.0.1:11434/v1/chat/completions" },
  custom: { label: "OpenAI-compatible endpoint", endpoint: "" },
};
type AIProvider = keyof typeof providers;
const AI_SETTING = "base.ai-provider";
const AI_PROFILE = "writing-assistant";

function AISettings() {
  const [saved, setSaved] = useState(() => localStorage.getItem(AI_SETTING) ?? "");
  const [provider, setProvider] = useState<AIProvider>("openai");
  const [endpoint, setEndpoint] = useState(providers.openai.endpoint);
  const [source, setSource] = useState("");
  const [instruction, setInstruction] = useState("Summarise the source in plain language.");
  const [draft, setDraft] = useState("");
  const [draftWorkspace, setDraftWorkspace] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const workspace = useData((s) => s.activeWorkspaceId);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return <>
    <h3 className="settings-h3">AI writing assistant</h3>
    <p className="settings-intro">Optional. Base sends only the instruction and source text you submit. Review the draft before saving it as a new page.</p>
    {!mac ? <p className="connect-status">AI connections are available on macOS.</p> : !saved ? (
      <form className="connect-form settings-group" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const settings = new FormData(form);
        void run(async () => {
          await invoke("connectivity_save", { id: AI_PROFILE, profile: { provider: "ai", endpoint: endpoint.trim(), model: settings.get("model"), apiKey: settings.get("key") || "", anthropic: provider === "anthropic" } });
          form.reset();
          setSaved(providers[provider].label);
          localStorage.setItem(AI_SETTING, providers[provider].label);
        });
      }}>
        <Field label="AI provider"><select className="input" value={provider} onChange={(event) => {
          const next = event.target.value as AIProvider;
          setProvider(next); setEndpoint(providers[next].endpoint);
        }}>{Object.entries(providers).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}</select></Field>
        <Field label="Request endpoint"><input className="input" value={endpoint} type="url" required onChange={(event) => setEndpoint(event.target.value)} /></Field>
        <div className="connect-grid">
          <Field label="Model"><input className="input" name="model" required /></Field>
          <Field label="API key"><input className="input" name="key" type="password" autoComplete="off" required={provider !== "ollama" && provider !== "custom"} /></Field>
        </div>
        <div className="connect-actions"><Button size="sm" type="submit" disabled={busy}>Enable AI</Button></div>
      </form>
    ) : <>
      <form className="connect-form settings-group" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          setDraft("");
          const output = await invoke<string>("connectivity_ai", { id: AI_PROFILE, instruction, content: source });
          setDraftWorkspace(workspace);
          setDraft(output);
        });
      }}>
        <Field label="Instruction"><input className="input" required maxLength={1000} value={instruction} onChange={(event) => setInstruction(event.target.value)} /></Field>
        <Field label="Source text"><textarea className="input" required maxLength={24000} rows={4} value={source} onChange={(event) => setSource(event.target.value)} /></Field>
        <div className="connect-actions">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => {
            await invoke("connectivity_forget", { id: AI_PROFILE });
            localStorage.removeItem(AI_SETTING);
            setDraft(""); setSource(""); setSaved("");
          })}>Disable AI</Button>
          <Button size="sm" type="submit" variant="secondary" disabled={busy}>{busy ? "Generating…" : `Send to ${saved}`}</Button>
        </div>
      </form>
      {draft && <div className="connect-form settings-group">
        <Field label="Review draft"><textarea className="input" rows={8} value={draft} onChange={(event) => setDraft(event.target.value)} /></Field>
        <div className="connect-actions">
          <Button size="sm" variant="ghost" onClick={() => setDraft("")}>Discard</Button>
          <Button size="sm" disabled={workspace !== draftWorkspace || !draft.trim()} onClick={() => {
            const page = createPage({ title: "AI draft" });
            savePageDoc(page.id, textToDoc(draft));
            setDraft("");
          }}>Save as new page</Button>
        </div>
      </div>}
    </>}
    {error && <p className="connect-status" role="alert">{error}</p>}
  </>;
}

type Operation = { kind: "createTask" | "createPage"; title: string; notes: string } | { kind: "updateTask"; id: string; title: string };
type Proposal = { id: string; workspaceId: string; operation: Operation };
type BridgeStatus = { active: boolean; workspace: string | null; pending: Proposal[]; audit: { sequence: number; timestamp: number; action: string; outcome: string }[] };
let credentials: { endpoint: string; token: string } | null = null;

function BridgeSettings() {
  const workspace = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const [allow, setAllow] = useState(false);
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const workspaceId = workspace?.id;
  const refresh = () => workspaceId
    ? invoke<BridgeStatus>("bridge_status", { workspace: workspaceId }).then(setStatus) : Promise.resolve();

  useEffect(() => {
    if (!isTauri() || !workspaceId) return;
    let stopped = false;
    const sync = async () => {
      try {
        const next = await invoke<BridgeStatus>("bridge_status", { workspace: workspaceId });
        if (!stopped) setStatus(next);
      } catch { /* displayed when a command is requested */ }
    };
    void sync();
    const timer = setInterval(() => void sync(), 2500);
    return () => { stopped = true; clearInterval(timer); };
  }, [workspaceId]);

  async function run(work: () => Promise<void>) {
    setWorking(true); setError("");
    try { await work(); await refresh(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setWorking(false); }
  }

  async function review(proposal: Proposal, approve: boolean) {
    if (!workspaceId || useData.getState().activeWorkspaceId !== workspaceId) throw new Error("Switch back to the proposal’s workspace.");
    const operation = await invoke<Operation | null>("bridge_review", { workspace: workspaceId, id: proposal.id, approve });
    if (!operation) return;
    if (useData.getState().activeWorkspaceId !== workspaceId) {
      // The proposal is consumed, but must never write into another workspace.
      throw new Error("Workspace changed. Ask Bridge to resubmit the proposal.");
    }
    if (operation.kind === "createTask") createTask({ title: operation.title, notes: operation.notes });
    else if (operation.kind === "createPage") {
      const page = createPage({ title: operation.title });
      savePageDoc(page.id, textToDoc(operation.notes));
    } else if ("id" in operation) {
      const row = getRecord("tasks", operation.id);
      if (!row || row.deletedAt) throw new Error("The task is no longer available.");
      patchRecord("tasks", row.id, { title: operation.title }, "Approve Bridge proposal");
    }
  }

  return <>
    <h3 className="settings-h3">Bridge & MCP</h3>
    <p className="settings-intro">Give a local MCP client access to one workspace. Private pages stay excluded. Proposed edits require your approval here.</p>
    {!isTauri() ? <p className="connect-status">The local MCP service is available in the desktop app.</p> : <>
      <div className="settings-group">
        <div className="settings-row">
          <div className="grow">
            <div className="settings-label">{status?.active ? status.workspace === workspaceId ? `Connected to ${workspace?.name}` : "Connected to another workspace" : "Local MCP service"}</div>
            {!status?.active && <label className="connect-check"><input type="checkbox" checked={allow} onChange={(event) => setAllow(event.target.checked)} /> Allow clients to propose edits</label>}
          </div>
          <Button size="sm" disabled={working || !workspaceId || !status} variant="secondary" onClick={() => void run(async () => {
            if (status?.active) {
              await invoke("bridge_stop");
              credentials = null;
              setShow(false); setCopied(false);
            } else {
              credentials = await invoke("bridge_start", { workspace: workspaceId, allowProposals: allow });
            }
          })}>{status?.active ? "Stop and revoke token" : "Start local service"}</Button>
        </div>
        {status?.active && status.workspace === workspaceId && credentials && <div className="settings-row">
          <div className="grow">
            <div className="settings-label mono">{credentials.endpoint}</div>
            <div className="settings-desc">{show ? <code className="connect-token">{credentials.token}</code> : "Configure the URL and bearer token in your MCP client."}</div>
          </div>
          <div className="settings-control">
            <Button size="sm" onClick={() => setShow(!show)}>{show ? "Hide token" : "Show token"}</Button>
            <Button size="sm" onClick={() => void run(async () => {
              if (!credentials) return;
              await navigator.clipboard.writeText(credentials.token);
              setCopied(true);
            })}>{copied ? "Copied" : "Copy token"}</Button>
          </div>
        </div>}
      </div>
      {status?.pending.map((proposal) => <div className="connect-form settings-group" key={proposal.id}>
        <div><strong>{proposal.operation.kind === "createTask" ? "Create task" : proposal.operation.kind === "createPage" ? "Create page" : "Rename task"}</strong></div>
        {"id" in proposal.operation && <div className="settings-desc">Current title · {getRecord("tasks", proposal.operation.id)?.title ?? "Task unavailable"}</div>}
        <div>{proposal.operation.title}</div>
        {"notes" in proposal.operation && <div className="connect-proposal">{proposal.operation.notes}</div>}
        <div className="connect-actions">
          <Button size="sm" disabled={working} onClick={() => void run(() => review(proposal, false))}>Dismiss</Button>
          <Button size="sm" disabled={working} variant="secondary" onClick={() => void run(() => review(proposal, true))}>Approve</Button>
        </div>
      </div>)}
      {!!status?.audit.length && <details className="connect-status"><summary>Recent activity</summary><ul>
        {status.audit.map((item) => <li key={item.sequence}>{new Date(item.timestamp * 1000).toLocaleString()} · {item.action.replaceAll("_", " ")} · {item.outcome}</li>)}
      </ul></details>}
    </>}
    {error && <p className="connect-status" role="alert">{error}</p>}
  </>;
}

export function ConnectivitySettings() {
  const id = useData((s) => s.activeWorkspaceId);
  return <>
    <h2 className="settings-h">Integrations</h2>
    <CalendarSettings key={"calendar-" + id} />
    <BridgeSettings key={"bridge-" + id} />
    <AISettings />
  </>;
}
