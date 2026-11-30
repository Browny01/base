import { useEffect, useState, type ReactNode } from "react";

/** A headline number with a label. */
export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "danger" | "success" }) {
  return (
    <div className="mod-stat">
      <div className="mod-stat-value tabular" data-tone={tone}>{value}</div>
      <div className="faint mod-stat-label">{label}</div>
      {sub && <div className="faint mod-stat-sub">{sub}</div>}
    </div>
  );
}

export interface BarDatum {
  label: string;
  /** One value per series. */
  values: number[];
  title?: string;
}

/**
 * Small column chart. Each datum can carry several series (side by side).
 * Pure CSS bars: no chart library, scales with the container.
 */
export function Bars({ data, series, format, height, ariaLabel, target, maxLabels = 12 }: {
  data: BarDatum[];
  series: Array<{ name: string; color: string }>;
  format: (n: number) => string;
  height?: number;
  ariaLabel: string;
  /** Optional horizontal reference line. */
  target?: number | null;
  /** At most this many axis labels (narrow cards use fewer). */
  maxLabels?: number;
}) {
  const max = Math.max(1, target ?? 0, ...data.flatMap((d) => d.values));
  const every = Math.max(1, Math.ceil(data.length / maxLabels));
  return (
    <div className="mod-bars-wrap">
      <div className="mod-bars" role="img" aria-label={ariaLabel} style={height ? { height } : undefined}>
        {target ? <div className="mod-bars-target" style={{ bottom: `${(target / max) * 100}%` }} /> : null}
        {data.map((d, i) => (
          <div key={i} className="mod-bar-col" title={d.title ?? `${d.label}: ${d.values.map((v, k) => `${series[k]?.name ?? ""} ${format(v)}`).join(" · ")}`}>
            <div className="mod-bar-stack">
              {d.values.map((v, k) => (
                <span key={k} className="mod-bar" style={{ height: `${(Math.max(0, v) / max) * 100}%`, background: series[k]?.color }} />
              ))}
            </div>
            <span className="mod-bar-label">{i % every === 0 ? d.label : ""}</span>
          </div>
        ))}
      </div>
      {series.length > 1 && (
        <div className="mod-legend">
          {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars for a ranked breakdown, with an optional intended share per row. */
export function HBars({ rows, format, ariaLabel }: {
  rows: Array<{ key: string; label: ReactNode; value: number; color?: string; intended?: number | null; right?: ReactNode }>;
  format: (n: number) => string;
  ariaLabel: string;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.intended ?? 0)));
  return (
    <ul className="mod-hbars" aria-label={ariaLabel}>
      {rows.map((r) => (
        <li key={r.key} className="mod-hbar">
          <span className="mod-hbar-label truncate">{r.label}</span>
          <span className="mod-hbar-track">
            <span className="mod-hbar-fill" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
            {r.intended != null && <span className="mod-hbar-intended" style={{ left: `${(r.intended / max) * 100}%` }} title={`Intended ${format(r.intended)}`} />}
          </span>
          <span className="mod-hbar-value tabular">{r.right ?? format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A text input that saves on blur / Enter and resyncs when the stored value changes. */
export function InlineText({ value, onSave, className, placeholder, ariaLabel, multiline, rows }: {
  value: string; onSave: (v: string) => void; className?: string; placeholder?: string; ariaLabel: string; multiline?: boolean; rows?: number;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const save = () => v !== value && onSave(v);
  if (multiline) {
    return <textarea className={className ?? "goal-text"} rows={rows ?? 3} value={v} placeholder={placeholder} aria-label={ariaLabel} onChange={(e) => setV(e.target.value)} onBlur={save} />;
  }
  return (
    <input className={className ?? "input"} value={v} placeholder={placeholder} aria-label={ariaLabel} onChange={(e) => setV(e.target.value)} onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") (setV(value), (e.target as HTMLInputElement).blur());
      }} />
  );
}

/** Label + control row used in detail pages. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="habit-form-row"><span>{label}</span>{children}</div>;
}

/** Fires `onNew` for the context-aware "c" / ⌘N shortcut while this pane is focused. */
export function useNewShortcut(focused: boolean, onNew: () => void) {
  useEffect(() => {
    if (!focused) return;
    const h = (e: Event) => {
      e.preventDefault();
      onNew();
    };
    window.addEventListener("base:new", h);
    return () => window.removeEventListener("base:new", h);
  }, [focused, onNew]);
}
