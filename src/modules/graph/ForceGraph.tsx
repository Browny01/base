import { useEffect, useRef } from "react";
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import type { GraphLink, GraphNode } from "@/domain/graph";
import { useUi } from "@/state/ui";

type SimNode = GraphNode & SimulationNodeDatum;
type SimLink = { source: SimNode; target: SimNode };

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return { node: v("--fg-muted"), daily: v("--fg-faint"), accent: v("--accent"), link: v("--border-strong"), text: v("--fg-secondary"), bg: v("--bg-content") };
}

/**
 * Canvas force-directed graph. Drag to pan, scroll to zoom, click a node to open it.
 * Simulation stops when it settles, so an idle graph costs no CPU.
 */
export function ForceGraph({
  nodes,
  links,
  focusId,
  onOpen,
  compact,
}: {
  nodes: GraphNode[];
  links: GraphLink[];
  focusId?: string;
  onOpen: (id: string, newTab: boolean) => void;
  compact?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useUi((s) => s.appearance.theme + s.appearance.accent);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const colors = palette();
    const simNodes: SimNode[] = nodes.map((n) => ({ ...n }));
    const byId = new Map(simNodes.map((n) => [n.id, n]));
    const simLinks: SimLink[] = links.flatMap((l) => {
      const s = byId.get(l.source);
      const t = byId.get(l.target);
      return s && t ? [{ source: s, target: t }] : [];
    });
    const adj = new Map<string, Set<string>>();
    for (const l of simLinks) {
      (adj.get(l.source.id) ?? adj.set(l.source.id, new Set()).get(l.source.id)!).add(l.target.id);
      (adj.get(l.target.id) ?? adj.set(l.target.id, new Set()).get(l.target.id)!).add(l.source.id);
    }

    let w = 0, h = 0, dpr = 1;
    let view = { x: 0, y: 0, k: compact ? 1 : 0.9 };
    let hover: SimNode | null = null;
    let frame = 0;
    const radius = (n: SimNode) => (compact ? 3.5 : 3) + Math.sqrt(n.degree) * (compact ? 1.6 : 1.8);

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      dpr = window.devicePixelRatio || 1;
      w = r.width;
      h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      draw();
    };

    const toWorld = (px: number, py: number) => ({ x: (px - w / 2 - view.x) / view.k, y: (py - h / 2 - view.y) / view.k });

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2 + view.x, h / 2 + view.y);
      ctx.scale(view.k, view.k);
      const lit = hover ? adj.get(hover.id) ?? new Set<string>() : null;
      ctx.lineWidth = 1 / view.k;
      for (const l of simLinks) {
        const on = hover && (l.source === hover || l.target === hover);
        ctx.strokeStyle = on ? colors.accent : colors.link;
        ctx.globalAlpha = hover && !on ? 0.25 : on ? 0.9 : 0.6;
        ctx.beginPath();
        ctx.moveTo(l.source.x!, l.source.y!);
        ctx.lineTo(l.target.x!, l.target.y!);
        ctx.stroke();
      }
      for (const n of simNodes) {
        const isFocus = n.id === focusId;
        const on = !hover || n === hover || lit!.has(n.id);
        ctx.globalAlpha = on ? 1 : 0.25;
        ctx.fillStyle = isFocus || n === hover ? colors.accent : n.daily ? colors.daily : colors.node;
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, radius(n), 0, Math.PI * 2);
        ctx.fill();
      }
      // Labels: always for focus/hover/neighbours; others once zoomed in or in small graphs.
      const showAll = view.k > 1.2 || simNodes.length < 40;
      ctx.font = `${11 / view.k}px Inter Variable, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = colors.text;
      for (const n of simNodes) {
        const important = n.id === focusId || n === hover || (lit?.has(n.id) ?? false);
        if (!showAll && !important && n.degree < 6) continue;
        ctx.globalAlpha = hover && !important ? 0.2 : 1;
        const label = n.label.length > 32 ? n.label.slice(0, 31) + "…" : n.label;
        ctx.fillText(label, n.x!, n.y! + radius(n) + 12 / view.k);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    };

    const sim = forceSimulation(simNodes)
      .force("link", forceLink<SimNode, SimLink>(simLinks).distance(compact ? 46 : 60).strength(0.6))
      .force("charge", forceManyBody().strength(compact ? -110 : -90).distanceMax(400))
      .force("center", forceCenter(0, 0))
      .force("x", forceX(0).strength(0.04))
      .force("y", forceY(0).strength(0.04))
      .force("collide", forceCollide<SimNode>().radius((n) => radius(n) + 2))
      .alphaDecay(simNodes.length > 1500 ? 0.06 : 0.028)
      .stop();
    // Pre-settle off-screen so the first paint isn't a jumble.
    const preTicks = Math.min(120, Math.ceil(30000 / Math.max(1, simNodes.length)));
    for (let i = 0; i < preTicks; i++) sim.tick();
    const loop = () => {
      sim.tick();
      draw();
      frame = sim.alpha() > sim.alphaMin() ? requestAnimationFrame(loop) : 0;
    };
    const kick = (alpha = 0.3) => {
      sim.alpha(Math.max(sim.alpha(), alpha));
      if (!frame) frame = requestAnimationFrame(loop);
    };

    const hit = (px: number, py: number): SimNode | null => {
      const p = toWorld(px, py);
      let best: SimNode | null = null;
      let bestD = Infinity;
      for (const n of simNodes) {
        const d = (n.x! - p.x) ** 2 + (n.y! - p.y) ** 2;
        const r = radius(n) + 4 / view.k;
        if (d < r * r && d < bestD) (best = n), (bestD = d);
      }
      return best;
    };

    let drag: { mode: "pan" | "node"; node?: SimNode; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null = null;
    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { px: e.clientX - r.left, py: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
      const { px, py } = local(e);
      const n = hit(px, py);
      canvas.setPointerCapture(e.pointerId);
      drag = { mode: n ? "node" : "pan", node: n ?? undefined, sx: px, sy: py, vx: view.x, vy: view.y, moved: false };
      if (n) {
        n.fx = n.x;
        n.fy = n.y;
      }
    };
    const onMove = (e: PointerEvent) => {
      const { px, py } = local(e);
      if (!drag) {
        const n = hit(px, py);
        if (n !== hover) {
          hover = n;
          canvas.style.cursor = n ? "pointer" : "grab";
          if (!frame) draw();
        }
        return;
      }
      if (Math.abs(px - drag.sx) + Math.abs(py - drag.sy) > 3) drag.moved = true;
      if (drag.mode === "pan") {
        view = { ...view, x: drag.vx + px - drag.sx, y: drag.vy + py - drag.sy };
        if (!frame) draw();
      } else if (drag.node) {
        const p = toWorld(px, py);
        drag.node.fx = p.x;
        drag.node.fy = p.y;
        kick(0.2);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (drag?.node) {
        drag.node.fx = null;
        drag.node.fy = null;
        if (!drag.moved) onOpen(drag.node.id, e.metaKey || e.ctrlKey);
      }
      drag = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { px, py } = local(e);
      const before = toWorld(px, py);
      const k = Math.min(4, Math.max(0.15, view.k * Math.exp(-e.deltaY * 0.0015)));
      view = { k, x: px - w / 2 - before.x * k, y: py - h / 2 - before.y * k };
      if (!frame) draw();
    };
    const onLeave = () => {
      hover = null;
      if (!frame) draw();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    resize();
    kick(0.6);
    return () => {
      cancelAnimationFrame(frame);
      sim.stop();
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [nodes, links, focusId, onOpen, compact, theme]);

  return <canvas ref={canvasRef} className="force-graph" role="img" aria-label={`Graph of ${nodes.length} pages and ${links.length} links`} />;
}
