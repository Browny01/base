import { useMemo } from "react";
import { FileText, Hash } from "lucide-react";
import { EmptyState } from "@/design/ui";
import { taggedWith, useData } from "@/data/store";
import { formatRelativeTime } from "@/domain/dates";
import { navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";
import { pageTitle } from "@/app/routeMeta";

export default function TagView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const tag = useData((s) => s.tables.tags.get(id));
  const rv = useData((s) => s.versions.relations);
  const pv = useData((s) => s.versions.pages);
  const pages = useMemo(() => taggedWith(id), [id, rv, pv]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PaneHeader />
      <PaneBody scrollKey={scrollKey}>
        {!pages.length ? (
          <EmptyState icon={Hash} title={`Nothing tagged #${tag?.name ?? ""}`}>Add this tag to a page from the line under its title.</EmptyState>
        ) : (
          <div className="trash-list">
            {pages.map((p) => (
              <button key={p.id} className="trash-row trash-row-link" onClick={(e) => navigate({ kind: "page", id: p.id }, { newTab: e.metaKey || e.ctrlKey })}>
                <FileText strokeWidth={1.75} />
                <span className="truncate grow">{pageTitle(p.title)}</span>
                <span className="faint truncate tag-snippet">{p.content.slice(0, 90)}</span>
                <span className="faint trash-time">{formatRelativeTime(p.updatedAt)}</span>
              </button>
            ))}
          </div>
        )}
      </PaneBody>
    </>
  );
}
