import { useMemo } from "react";
import { Check } from "lucide-react";
import { parseLocalDate, today, toLocalDate } from "@/domain/dates";
import { levelLabel, statusLabel } from "@/domain/goals";
import type { Goal, Id } from "@/domain/types";
import { navigate } from "@/state/ui";
import { pctLabel } from "./goalUi";

const LABEL_W = 260;
const YEAR_W = 220;

/**
 * Ambitions across years: one lane per category, a bar per goal from its
 * start to its target date. Opportunities are dashed; goals without a target
 * date show as a dot where they start.
 */
export function LifeRoadmap({ goals, progress }: { goals: Goal[]; progress: Map<Id, number | null> }) {
  const t = today();
  const thisYear = parseLocalDate(t).getFullYear();
  const { first, last, lanes } = useMemo(() => {
    let first = thisYear;
    let last = thisYear + 4;
    for (const g of goals) {
      const s = g.startDate ?? toLocalDate(new Date(g.createdAt));
      first = Math.min(first, parseLocalDate(s).getFullYear());
      if (g.targetDate) last = Math.max(last, parseLocalDate(g.targetDate).getFullYear());
    }
    const by = new Map<string, Goal[]>();
    for (const g of goals) (by.get(g.category || "") ?? by.set(g.category || "", []).get(g.category || "")!).push(g);
    const lanes = [...by.entries()]
      .sort(([a], [b]) => (a ? (b ? a.localeCompare(b) : -1) : 1))
      .map(([cat, list]) => ({ cat, list: list.sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? "") || a.sortKey - b.sortKey) }));
    return { first, last: Math.min(last, first + 30), lanes };
  }, [goals, thisYear]);

  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const x = (d: string) => {
    const date = parseLocalDate(d);
    const y = date.getFullYear();
    const start = new Date(y, 0, 1).getTime();
    const frac = (date.getTime() - start) / (new Date(y + 1, 0, 1).getTime() - start);
    return (y - first + frac) * YEAR_W;
  };
  const width = years.length * YEAR_W;

  return (
    <div className="timeline roadmap life-roadmap">
      <div className="timeline-canvas" style={{ width: width + LABEL_W }}>
        <div className="timeline-grid" style={{ width, marginLeft: LABEL_W }}>
          {years.map((y, i) => (
            <span key={y} className="timeline-month life-year" data-current={y === thisYear || undefined} style={{ left: i * YEAR_W }}>{y}</span>
          ))}
          {years.flatMap((_, i) => [1, 2, 3].map((q) => <span key={`${i}-${q}`} className="life-quarter" style={{ left: i * YEAR_W + (q * YEAR_W) / 4 }} />))}
          <span className="timeline-today" style={{ left: x(t) }} title="Today" />
        </div>
        <div className="timeline-rows">
          {lanes.map(({ cat, list }) => (
            <div key={cat || "none"}>
              <div className="roadmap-group">{cat || "Uncategorised"} <span className="faint tabular">{list.length}</span></div>
              {list.map((g) => {
                const start = g.startDate ?? toLocalDate(new Date(g.createdAt));
                const ratio = progress.get(g.id) ?? null;
                const tip = `${g.name} · ${levelLabel(g.level)} · ${statusLabel(g.status)}${g.targetDate ? ` · by ${g.targetDate}` : ""} · ${pctLabel(ratio)}`;
                return (
                  <div key={g.id} className="timeline-row" data-clickable onClick={() => navigate({ kind: "goal", id: g.id })}>
                    <span className="timeline-label truncate" style={{ width: LABEL_W }}>
                      <span className="tag-dot" style={{ background: g.color }} />
                      <span className="truncate">{g.name}</span>
                      <span className="faint roadmap-status">{statusLabel(g.status)}</span>
                    </span>
                    {g.targetDate && g.targetDate >= start ? (
                      <span
                        className="timeline-bar roadmap-bar life-bar"
                        data-status={g.status}
                        style={{
                          left: LABEL_W + x(start),
                          width: Math.max(10, x(g.targetDate) - x(start)),
                          background: `color-mix(in oklab, ${g.color} 26%, transparent)`,
                          borderColor: g.color,
                        }}
                        title={tip}
                      >
                        <span className="roadmap-fill" style={{ width: `${Math.round((ratio ?? 0) * 100)}%`, background: g.color }} />
                        {g.status === "achieved" && <Check size={11} strokeWidth={2.5} className="life-check" />}
                      </span>
                    ) : (
                      <span className="roadmap-dot" style={{ left: LABEL_W + x(start), background: g.color }} title={`${tip} · no target date`} />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
