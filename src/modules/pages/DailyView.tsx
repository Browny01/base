import { useEffect, useMemo } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, NotebookPen } from "lucide-react";
import { Button, IconButton } from "@/design/ui";
import { dailyNoteFor, getOrCreateDailyNote, useData } from "@/data/store";
import { addDays, formatLongDate, parseLocalDate, today } from "@/domain/dates";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { DocumentView } from "./PageView";

/** One page per day. Today's note is created on open; past and future days on request. */
export default function DailyView({ date, scrollKey }: { date?: string; scrollKey: string }) {
  const day = date ?? today();
  const pv = useData((s) => s.versions.pages);
  const page = useMemo(() => dailyNoteFor(day), [day, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  const isToday = day === today();

  useEffect(() => {
    if (!page && isToday) getOrCreateDailyNote(day);
  }, [page, isToday, day]);

  const nav = (
    <>
      <IconButton icon={ChevronLeft} label="Previous day" onClick={() => navigate({ kind: "daily", date: addDays(day, -1) })} />
      {!isToday && <Button size="sm" onClick={() => navigate({ kind: "daily" })}>Today</Button>}
      <IconButton icon={ChevronRight} label="Next day" onClick={() => navigate({ kind: "daily", date: addDays(day, 1) })} />
      <label className="icon-btn" title="Pick a date" style={{ position: "relative" }}>
        <CalendarDays size={16} strokeWidth={1.75} />
        <input
          type="date"
          aria-label="Go to date"
          value={day}
          onChange={(e) => e.target.value && navigate({ kind: "daily", date: e.target.value })}
          style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
        />
      </label>
      <span className="divider" />
    </>
  );

  if (page) return <DocumentView key={page.id} page={page} scrollKey={scrollKey} extraActions={nav} />;
  return (
    <>
      <PaneHeader actions={nav} />
      <PaneBody scrollKey={scrollKey}>
        {!isToday && (
          <div className="empty">
            <div className="empty-icon"><NotebookPen strokeWidth={1.75} /></div>
            <div className="empty-title">No note for {formatLongDate(parseLocalDate(day))}</div>
            <div className="empty-actions">
              <Button variant="secondary" onClick={() => getOrCreateDailyNote(day)}>Create note</Button>
            </div>
          </div>
        )}
      </PaneBody>
    </>
  );
}
