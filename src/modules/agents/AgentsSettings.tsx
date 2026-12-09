import { useEffect, useState, type ReactNode } from "react";
import { Copy, RefreshCw, Trash2 } from "lucide-react";
import { Button, IconButton, Segmented, Switch } from "@/design/ui";
import { addMachine, apiToken, configureApi, removeMachine, subscribeBoard, tailscaleStatus, useAgents } from "@/data/agents";
import { toast } from "@/state/toasts";
import "./agents.css";

function Row({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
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

const LOOPBACK = "127.0.0.1";

/** Settings → Agents: the Agent API switch, where it listens, its token, alerts and other machines. */
export function AgentsSettings() {
  const available = useAgents((s) => s.available);
  const board = useAgents((s) => s.board);
  const [tailnetIp, setTailnetIp] = useState<string | null>(null);
  const [port, setPort] = useState("");
  const [machine, setMachine] = useState({ name: "", url: "", token: "" });
  useEffect(() => subscribeBoard(), []);
  useEffect(() => void tailscaleStatus().then((t) => setTailnetIp(t.running ? t.ipv4 : null), () => {}), []);
  useEffect(() => setPort(String(board?.api.port ?? 3737)), [board?.api.port]);

  if (!available) {
    return (
      <>
        <h2 className="settings-h">Agents</h2>
        <p className="settings-intro">The agent board and its API run in the Base desktop app. Agents can't reach a browser tab.</p>
      </>
    );
  }
  if (!board) return <h2 className="settings-h">Agents</h2>;
  const api = board.api;
  const save = (patch: Partial<typeof api>) =>
    configureApi({ enabled: api.enabled, bind: api.bind, port: api.port, notify: api.notify, ...patch }).then(
      (s) => s.error && toast({ title: "Agent API not running", description: s.error, tone: "danger" }),
      (e) => toast({ title: "Couldn't change the Agent API", description: String(e), tone: "danger" }),
    );
  const bindChoice = api.bind === LOOPBACK ? "loopback" : "tailnet";

  return (
    <>
      <h2 className="settings-h">Agents</h2>
      <p className="settings-intro">
        Coding agents (Claude Code, Codex, T3 threads…) post status and questions to the Agents board through a small HTTP API with MCP.
        It's off by default and, when on, listens on this machine only unless you choose your tailnet address.
        Requests from other machines need the bearer token; other websites are refused.
      </p>
      <div className="settings-group">
        <Row label="Agent API" description={api.running ? `Running at ${api.url}` : api.error ? `Not running: ${api.error}` : "Off"}>
          <Switch checked={api.enabled} label="Agent API" onChange={(v) => void save({ enabled: v })} />
        </Row>
        <Row label="Listen on" description={tailnetIp ? `Tailnet address: ${tailnetIp}. Agents there must send the token.` : "Tailscale isn't running, so only this machine is available."}>
          <Segmented
            label="Listen on"
            value={bindChoice}
            onChange={(v) => void save({ bind: v === "loopback" ? LOOPBACK : tailnetIp ?? LOOPBACK })}
            options={tailnetIp || bindChoice === "tailnet" ? [{ value: "loopback", label: "This machine" }, { value: "tailnet", label: "Tailnet" }] : [{ value: "loopback", label: "This machine" }]}
          />
        </Row>
        <Row label="Port">
          <input className="input agents-port" inputMode="numeric" value={port} aria-label="Port"
            onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))}
            onBlur={() => Number(port) !== api.port && Number(port) >= 1024 && Number(port) <= 65535 && void save({ port: Number(port) })} />
        </Row>
        <Row label="Bearer token" description="Needed by agents on other machines and anything behind tailscale serve. Rotating it disconnects them.">
          <div style={{ display: "flex", gap: "var(--space-1)" }}>
            <Button size="sm" onClick={() => void apiToken().then((t) => navigator.clipboard.writeText(t)).then(() => toast({ title: "Token copied", tone: "success", duration: 2000 }))}><Copy strokeWidth={1.75} /> Copy</Button>
            <Button size="sm" onClick={() => window.confirm("Rotate the token? Agents using the old one stop working.") && void apiToken(true).then(() => toast({ title: "Token rotated", tone: "success" }))}><RefreshCw strokeWidth={1.75} /> Rotate</Button>
          </div>
        </Row>
        <Row label="Desktop alerts for questions" description="Shows the repo and topic only, never the message.">
          <Switch checked={api.notify} label="Desktop alerts for questions" onChange={(v) => void save({ notify: v })} />
        </Row>
      </div>

      <h3 className="settings-h" style={{ fontSize: "var(--text-md)", marginTop: "var(--space-6)" }}>Other machines</h3>
      <p className="settings-intro">Mirror boards from other machines running Base with the Agent API on (their URL and token). Sleeping laptops show quietly as asleep.</p>
      <div className="settings-group">
        {board.machines.map((m) => (
          <Row key={m.id} label={m.name} description={`${m.url} · ${m.status}${m.error ? ` (${m.error})` : ""}`}>
            <IconButton icon={Trash2} label={`Remove ${m.name}`} size="sm" onClick={() => void removeMachine(m.id)} />
          </Row>
        ))}
        <form className="agents-machine-form" onSubmit={(e) => {
          e.preventDefault();
          void addMachine(machine.name, machine.url, machine.token).then(
            () => setMachine({ name: "", url: "", token: "" }),
            (err) => toast({ title: "Couldn't add the machine", description: String(err), tone: "danger" }),
          );
        }}>
          <input className="input" placeholder="Name" aria-label="Machine name" value={machine.name} onChange={(e) => setMachine({ ...machine, name: e.target.value })} />
          <input className="input" placeholder="https://laptop.tailnet.ts.net:8443" aria-label="Machine URL" value={machine.url} onChange={(e) => setMachine({ ...machine, url: e.target.value })} />
          <input className="input" type="password" placeholder="Its bearer token" aria-label="Machine token" autoComplete="off" value={machine.token} onChange={(e) => setMachine({ ...machine, token: e.target.value })} />
          <Button size="sm" type="submit" disabled={!machine.url.trim()}>Add</Button>
        </form>
      </div>
    </>
  );
}
