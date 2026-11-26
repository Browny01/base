import { useEffect, useState } from "react";
import { listActivity } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import type { Activity } from "@/domain/types";

/** Recent history for one entity. Reloads when the entity changes. */
export function ActivityList({ entityId, updatedAt }: { entityId: string; updatedAt: number }) {
  const [rows, setRows] = useState<Activity[] | null>(null);
  useEffect(() => {
    let live = true;
    // Let the queued write land first so the newest entry is included.
    const t = setTimeout(() => void listActivity(entityId, 12).then((r) => live && setRows(r)), 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [entityId, updatedAt]);
  if (!rows) return null;
  if (!rows.length) return <div className="faint" style={{ fontSize: "var(--text-xs)" }}>No history yet.</div>;
  return (
    <ol className="activity">
      {rows.map((a) => (
        <li key={a.id}>
          <span className="activity-dot" />
          <span className="grow truncate">{a.label}</span>
          <span className="faint">{formatRelativeTime(a.at)}</span>
        </li>
      ))}
    </ol>
  );
}
