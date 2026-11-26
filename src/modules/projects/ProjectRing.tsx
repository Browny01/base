import { useMemo } from "react";
import { projectProgress, useData } from "@/data/store";

/** Small circular progress indicator in the project's colour. */
export function ProjectRing({ projectId, color, size = 14 }: { projectId: string; color: string; size?: number }) {
  const tv = useData((s) => s.versions.tasks);
  const { ratio, total } = useMemo(() => projectProgress(projectId), [projectId, tv]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = size / 2 - 1.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="project-ring" aria-label={total ? `${Math.round(ratio * 100)}% complete` : "No tasks"}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeOpacity={0.3} strokeWidth={1.75} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeDasharray={`${c * ratio} ${c}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dasharray var(--dur-layout) var(--ease-out)" }}
      />
    </svg>
  );
}
