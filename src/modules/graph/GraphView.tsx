import { useCallback, useMemo, useState } from "react";
import { Waypoints } from "lucide-react";
import { EmptyState, Segmented } from "@/design/ui";
import { useData } from "@/data/store";
import { buildGraph } from "@/domain/graph";
import { navigate } from "@/state/ui";
import { PaneHeader } from "@/app/shell/Pane";
import { ForceGraph } from "./ForceGraph";

export default function GraphView() {
  const pages = useData((s) => s.tables.pages);
  const relations = useData((s) => s.tables.relations);
  const pv = useData((s) => s.versions.pages);
  const rv = useData((s) => s.versions.relations);
  const [orphans, setOrphans] = useState<"show" | "hide">("hide");
  const [daily, setDaily] = useState<"show" | "hide">("show");
  const graph = useMemo(() => {
    const g = buildGraph(pages.values(), relations.values(), { includeOrphans: orphans === "show" });
    if (daily === "hide") {
      const keep = new Set(g.nodes.filter((n) => !n.daily).map((n) => n.id));
      return { nodes: g.nodes.filter((n) => keep.has(n.id)), links: g.links.filter((l) => keep.has(l.source) && keep.has(l.target)) };
    }
    return g;
  }, [pages, relations, pv, rv, orphans, daily]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = useCallback((id: string, newTab: boolean) => navigate({ kind: "page", id }, { newTab }), []);
  return (
    <>
      <PaneHeader
        actions={
          <>
            <Segmented label="Daily notes" value={daily} onChange={setDaily} options={[{ value: "show", label: "Daily notes" }, { value: "hide", label: "Hide daily" }]} />
            <Segmented label="Orphans" value={orphans} onChange={setOrphans} options={[{ value: "hide", label: "Linked only" }, { value: "show", label: "All pages" }]} />
          </>
        }
      />
      <div className="graph-wrap">
        {graph.nodes.length ? (
          <>
            <ForceGraph nodes={graph.nodes} links={graph.links} onOpen={open} />
            <div className="graph-legend faint">{graph.nodes.length.toLocaleString()} pages · {graph.links.length.toLocaleString()} links · scroll to zoom, drag to pan, click to open</div>
          </>
        ) : (
          <EmptyState icon={Waypoints} title="No links yet">Type [[ in a page to link it to another. Linked pages appear here.</EmptyState>
        )}
      </div>
    </>
  );
}
