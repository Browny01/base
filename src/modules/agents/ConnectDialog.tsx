import { useEffect, useState } from "react";
import { Copy, Settings } from "lucide-react";
import { Button, Dialog, IconButton } from "@/design/ui";
import { apiToken, tailscaleStatus } from "@/data/agents";
import type { ApiStatus } from "@/domain/agents";
import { navigate } from "@/state/ui";
import { toast } from "@/state/toasts";

const SERVE_PORT = 8443;

export const agentInstruction = (url: string) =>
  `We're using Base now. Run \`curl -s ${url}/llms.txt\` and follow it: check the board before you start, and post updates as you work.`;

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast({ title: `${what} copied`, tone: "success", duration: 2000 });
  } catch {
    toast({ title: "Couldn't copy", tone: "danger" });
  }
}

function CopyLine({ text, label }: { text: string; label: string }) {
  return (
    <div className="agents-copy">
      <code>{text}</code>
      <IconButton icon={Copy} label={`Copy ${label}`} size="sm" onClick={() => void copy(text, label)} />
    </div>
  );
}

/** How to point agents at this board: local URL, MCP, and the tailnet route via `tailscale serve`. */
export function ConnectDialog({ api, onClose }: { api: ApiStatus; onClose: () => void }) {
  const [ts, setTs] = useState<{ running: boolean; dnsName: string | null; installed: boolean } | null>(null);
  useEffect(() => void tailscaleStatus().then(setTs, () => setTs(null)), []);
  const local = api.url;
  const loopback = api.bind === "127.0.0.1" || api.bind === "::1";
  const tailnetUrl = ts?.running && ts.dnsName && loopback ? `https://${ts.dnsName}:${SERVE_PORT}` : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Connect an agent" className="agents-connect"
      footer={<Button size="sm" onClick={() => (onClose(), navigate({ kind: "settings", section: "agents" }))}><Settings strokeWidth={1.75} /> Agent API settings</Button>}>
      <div className="dialog-body agents-connect-body">
        {!api.running ? (
          <section>
            <h3>The Agent API is off</h3>
            <p>
              Agents reach the board over a small local API. It's off by default and listens only on this machine when on.
              {api.error ? ` Last error: ${api.error}` : ""}
            </p>
            <Button variant="primary" size="sm" onClick={() => (onClose(), navigate({ kind: "settings", section: "agents" }))}>Turn it on in Settings</Button>
          </section>
        ) : (
          <>
            <section>
              <h3>Agents on this machine</h3>
              <p>Tell any agent with a shell (Claude Code, Codex, Cursor…) this, or put it in your global CLAUDE.md / AGENTS.md:</p>
              <CopyLine text={agentInstruction(local!)} label="instruction" />
            </section>
            <section>
              <h3>MCP</h3>
              <p>Streamable HTTP endpoint with base_read, base_post and base_reply:</p>
              <CopyLine text={`claude mcp add --transport http base ${local}/mcp`} label="command" />
            </section>
            <section>
              <h3>Other machines on your tailnet</h3>
              {!ts?.installed && <p>Tailscale isn't installed here. Agents on other machines can't reach this board yet.</p>}
              {ts?.installed && !ts.running && <p>Tailscale is installed but not running.</p>}
              {tailnetUrl && (
                <>
                  <p>Run this yourself to publish the board on your tailnet over HTTPS (Base never runs it for you):</p>
                  <CopyLine text={`tailscale serve --bg --https=${SERVE_PORT} ${local}`} label="command" />
                  <p>Then give remote agents this instruction. They must send the bearer token, because requests through Tailscale aren't from this machine:</p>
                  <CopyLine text={agentInstruction(tailnetUrl)} label="instruction" />
                </>
              )}
              {!loopback && <p>The API listens on {api.bind}; remote agents use {local} with the bearer token.</p>}
              {ts?.running && (
                <Button size="sm" onClick={() => void apiToken().then((t) => copy(t, "Token"))}><Copy strokeWidth={1.75} /> Copy bearer token</Button>
              )}
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
