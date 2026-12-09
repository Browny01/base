import { useState, type FormEvent } from "react";
import { Button } from "@/design/ui";
import { useData } from "@/data/store";
import {
  cloudAvailable, createPasswordAccount, setAccountPassword, signInWithPassword, downloadWorkspace, pauseSync, refreshCloudWorkspaces, sendCode, signOut, syncCurrent, useCloud, verifyCode,
} from "@/data/cloudSync";

export function AccountSync() {
  const { session, ready, busy, linked, blocked, paused, status, workspaces, conflict } = useCloud();
  const workspace = useData((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"email" | "password" | "signup">("email");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [sent, setSent] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function action(work: () => Promise<void>) {
    setWorking(true);
    setError("");
    setNotice("");
    try { await work(); }
    catch (err) {
      setError(err && typeof err === "object" && "message" in err ? String(err.message) : "Account request failed.");
    } finally { setWorking(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void action(async () => {
      if (sent) {
        await verifyCode(email.trim(), code.trim());
        setCode("");
        setSent(false);
      } else if (mode === "password") {
        await signInWithPassword(email.trim(), password);
        setPassword("");
      } else if (mode === "signup") {
        const signedIn = await createPasswordAccount(email.trim(), password);
        setPassword("");
        setSent(!signedIn);
      } else {
        await sendCode(email.trim());
        setSent(true);
      }
    });
  }

  function chooseMode(next: typeof mode) {
    setMode(next);
    setSent(false);
    setCode("");
    setPassword("");
    setError("");
    setNotice("");
  }

  const clash = conflict?.id === workspace?.id ? conflict : null;
  const otherWorkspaces = workspaces.filter((w) => w.workspace_id !== workspace?.id);
  return (
    <>
      <h2 className="settings-h">Account & sync</h2>
      {!cloudAvailable ? <p className="settings-intro">Cloud sync is unavailable in this build. Your workspaces are stored on this device.</p>
        : !ready ? <p role="status" className="settings-intro">Checking your account…</p>
        : !session ? (
          <>
            <p className="settings-intro">Sign in with the same email on each device to access your synced workspaces.</p>
            <form className="settings-group" onSubmit={submit}>
              <div className="settings-row">
                <label htmlFor="base-sync-email" className="settings-label">Email</label>
                <input id="base-sync-email" className="input" type="email" value={email} autoComplete="email"
                  onChange={(event) => setEmail(event.target.value)} required readOnly={sent} disabled={working} />
              </div>
              {!sent && mode !== "email" && <div className="settings-row">
                <label htmlFor="base-sync-password" className="settings-label">Password</label>
                <input id="base-sync-password" className="input" type="password" value={password}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  minLength={mode === "signup" ? 8 : undefined} required disabled={working}
                  onChange={(event) => setPassword(event.target.value)} />
              </div>}
              {sent && <div className="settings-row">
                <label htmlFor="base-sync-code" className="grow">
                  <span className="settings-label">Code or sign-in link</span>
                  <span className="settings-desc">Copy it from your email and paste it here.</span>
                </label>
                <input id="base-sync-code" className="input" autoComplete="one-time-code" value={code} type="password"
                  onChange={(event) => setCode(event.target.value)} required disabled={working} />
              </div>}
              <div className="settings-row">
                <div className="settings-control">
                  {sent
                    ? <Button type="button" size="sm" variant="ghost" disabled={working} onClick={() => chooseMode(mode)}>Change email</Button>
                    : <>
                      {mode !== "email" && <Button type="button" size="sm" variant="ghost" disabled={working} onClick={() => chooseMode("email")}>Use email link</Button>}
                      {mode !== "password" && <Button type="button" size="sm" variant="ghost" disabled={working} onClick={() => chooseMode("password")}>Use password</Button>}
                      {mode !== "signup" && <Button type="button" size="sm" variant="ghost" disabled={working} onClick={() => chooseMode("signup")}>Create account</Button>}
                    </>}
                  <Button type="submit" size="sm" variant="secondary" disabled={working}>
                    {sent || mode === "password" ? "Sign in" : mode === "signup" ? "Create account" : "Send sign-in email"}
                  </Button>
                </div>
              </div>
            </form>
          </>
        ) : (
          <>
            <div className="settings-group">
              <div className="settings-row">
                <div className="grow">
                  <div className="settings-label">{session.user.email}</div>
                  <div className="settings-desc">Signing out leaves downloaded workspaces on this device.</div>
                </div>
                <div className="settings-control">
                  <Button size="sm" disabled={working} aria-expanded={passwordOpen} onClick={() => {
                    setPassword("");
                    setPasswordOpen(!passwordOpen);
                  }}>Set password</Button>
                  <Button size="sm" disabled={working || busy} onClick={() => void action(async () => {
                    await signOut();
                    setPassword("");
                    setPasswordOpen(false);
                    chooseMode("password");
                  })}>Sign out</Button>
                </div>
              </div>
              {passwordOpen && <form className="settings-row" onSubmit={(event) => {
                event.preventDefault();
                void action(async () => {
                  await setAccountPassword(password);
                  setPassword("");
                  setPasswordOpen(false);
                  setNotice("Password saved.");
                });
              }}>
                <label htmlFor="base-sync-new-password" className="settings-label grow">New password</label>
                <input id="base-sync-new-password" className="input" type="password" value={password}
                  autoComplete="new-password" minLength={8} required disabled={working}
                  onChange={(event) => setPassword(event.target.value)} />
                <Button size="sm" type="submit" variant="secondary" disabled={working}>Save password</Button>
              </form>}
              {workspace && <div className="settings-row">
                <div className="grow">
                  <div className="settings-label">{workspace.name}</div>
                  <div className="settings-desc">{blocked
                    ? "This workspace is linked to another account."
                    : paused ? "Sync is paused on this device."
                      : linked ? "Syncs automatically while open."
                      : "Enabling sync uploads this workspace, including files and private journal entries."}</div>
                </div>
                <div className="settings-control">
                  {linked && !paused && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void pauseSync()}>Pause</Button>}
                  {!clash && <Button size="sm" variant="secondary" disabled={working || busy || blocked}
                    onClick={() => void syncCurrent(!linked || paused)}>{paused ? "Resume sync" : linked ? "Sync now" : "Enable sync"}</Button>}
                </div>
              </div>}
              {clash && <div className="settings-row">
                <div className="grow">
                  <div className="settings-label">{clash.count} conflicting {clash.count === 1 ? "change" : "changes"}</div>
                  <div className="settings-desc">Choose which version to use for the conflicting items. Base keeps other edits and saves a local backup first.</div>
                </div>
                <div className="settings-control">
                  <Button size="sm" disabled={busy} onClick={() => void syncCurrent(true, "local")}>Use this device</Button>
                  <Button size="sm" disabled={busy} onClick={() => void syncCurrent(true, "cloud")}>Use cloud</Button>
                </div>
              </div>}
            </div>
            <h3 className="settings-h3">Cloud workspaces</h3>
            <div className="settings-group">
              <div className="settings-row">
                <span className="settings-desc grow">{otherWorkspaces.length ? "Open a workspace synced to this account." : "Other synced workspaces will appear here."}</span>
                <Button size="sm" disabled={busy || working} onClick={() => void refreshCloudWorkspaces()}>Refresh</Button>
              </div>
                {otherWorkspaces.map((w) => <div className="settings-row" key={w.workspace_id}>
                  <span className="settings-label grow">{w.name}</span>
                  <Button size="sm" disabled={busy || working} onClick={() => void downloadWorkspace(w.workspace_id)}>Open workspace</Button>
                </div>)}
            </div>
          </>
        )}
      {session && status && <p className="settings-sync-status" role="status">{status}</p>}
      {notice && <p className="settings-sync-status" role="status">{notice}</p>}
      {error && <p className="settings-sync-status" role="alert">{error}</p>}
    </>
  );
}
