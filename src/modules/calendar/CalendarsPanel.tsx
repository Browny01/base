import { useState } from "react";
import { Download, Link2, RefreshCw, Settings, Trash2, Upload } from "lucide-react";
import { Button, IconButton } from "@/design/ui";
import { addSubscription, exportCalendarIcs, importIcs, patchRecord, refreshCalendar, removeSubscription, useData } from "@/data/store";
import { fetchText } from "@/data/platform";
import { formatRelativeTime } from "@/domain/dates";
import { toast } from "@/state/toasts";
import { navigate } from "@/state/ui";

export const fetchIcs = async (url: string) => (await fetchText(url)).body;

export async function syncCalendar(id: string, quiet = false) {
  try {
    const r = await refreshCalendar(id, fetchIcs);
    if (!quiet) toast({ title: `Calendar updated · ${r.count} events`, description: r.warnings[0], tone: "success" });
  } catch (err) {
    if (!quiet) toast({ title: "Couldn't update calendar", description: (err as Error).message, tone: "danger" });
  }
}

/** Show/hide calendars, subscribe to ICS feeds, import and export .ics. */
export function CalendarsPanel() {
  const calendars = useData((s) => s.tables.calendars);
  useData((s) => s.versions.calendars);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const list = [...calendars.values()].filter((c) => !c.deletedAt).sort((a, b) => a.createdAt - b.createdAt);

  const subscribe = async () => {
    const v = url.trim();
    if (!/^(https?|webcal):\/\//i.test(v)) return toast({ title: "Enter an https:// or webcal:// calendar address", tone: "danger" });
    setBusy(true);
    const cal = addSubscription(v);
    setUrl("");
    await syncCalendar(cal.id);
    setBusy(false);
  };

  const importFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".ics,text/calendar";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const r = importIcs(await f.text());
        toast({ title: `Imported ${r.imported} events`, description: r.warnings.slice(0, 2).join(" · ") || undefined, tone: "success" });
      } catch (err) {
        toast({ title: "Import failed", description: (err as Error).message, tone: "danger" });
      }
    };
    input.click();
  };

  const exportFile = () => {
    const blob = new Blob([exportCalendarIcs()], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `base-calendar-${new Date().toISOString().slice(0, 10)}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="cal-panel-list cal-cals">
      <div className="cal-cal-row">
        <span className="tag-dot" style={{ background: "var(--accent)" }} />
        <span className="grow">My calendar</span>
      </div>
      {list.map((c) => (
        <div key={c.id} className="cal-cal-row" data-hidden={!c.visible || undefined}>
          <input type="checkbox" checked={c.visible} aria-label={`Show ${c.name}`} style={{ accentColor: c.color }}
            onChange={() => patchRecord("calendars", c.id, { visible: !c.visible }, "Toggle calendar", { undoable: false })} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="truncate">{c.name}</div>
            <div className="faint truncate" style={{ fontSize: "var(--text-2xs)" }}>
              {c.lastError ? <span data-tone="danger">{c.lastError}</span> : c.lastSyncedAt ? `Updated ${formatRelativeTime(c.lastSyncedAt)}` : "Not synced yet"}
            </div>
          </div>
          {c.provider ? <IconButton icon={Settings} size="sm" label="Manage calendar connection"
            onClick={() => navigate({ kind: "settings", section: "integrations" })} /> : <>
            <IconButton icon={RefreshCw} size="sm" label="Refresh" onClick={() => void syncCalendar(c.id)} />
            <IconButton icon={Trash2} size="sm" label="Remove calendar" onClick={() => (removeSubscription(c.id), toast({ title: `Removed ${c.name}` }))} />
          </>}
        </div>
      ))}
      <div className="inspector-label" style={{ marginTop: 12 }}>Subscribe (read-only)</div>
      <div className="cal-sub-form">
        <input className="input" placeholder="https://…/calendar.ics" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void subscribe()} aria-label="Calendar address" />
        <IconButton icon={Link2} label="Subscribe" disabled={busy} onClick={() => void subscribe()} />
      </div>
      <p className="faint cal-help">
        Google Calendar: Settings → your calendar → “Secret address in iCal format”. Outlook and iCloud offer “publish”/“public” links. Updates every 30 minutes while Base is open.
      </p>
      <div className="cal-io">
        <Button size="sm" onClick={importFile}><Upload strokeWidth={1.75} /> Import .ics</Button>
        <Button size="sm" onClick={exportFile}><Download strokeWidth={1.75} /> Export .ics</Button>
      </div>
    </div>
  );
}

/** Refreshes subscriptions older than 30 minutes; called on start and every 30 minutes. */
export function startCalendarSync() {
  const tick = () => {
    const { tables } = useData.getState();
    for (const c of tables.calendars.values()) {
      if (c.deletedAt || !c.url) continue;
      if (!c.lastSyncedAt || Date.now() - c.lastSyncedAt > 30 * 60_000) void syncCalendar(c.id, true);
    }
  };
  setTimeout(tick, 5000);
  setInterval(tick, 30 * 60_000);
}
