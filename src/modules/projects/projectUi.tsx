import { CircleDashed, CircleDot, CirclePause, CircleCheck, CircleX } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { MenuEntry } from "@/design/ui";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "@/domain/types";
import { patchRecord } from "@/data/store";

export const STATUS_ORDER: ProjectStatus[] = ["active", "planned", "paused", "completed", "cancelled"];
export const STATUS_ICON: Record<ProjectStatus, LucideIcon> = {
  planned: CircleDashed,
  active: CircleDot,
  paused: CirclePause,
  completed: CircleCheck,
  cancelled: CircleX,
};

export function statusMenu(projectId: string, current: ProjectStatus): MenuEntry[] {
  return STATUS_ORDER.map((s) => ({
    label: PROJECT_STATUS_LABEL[s],
    icon: STATUS_ICON[s],
    checked: s === current,
    onSelect: () => patchRecord("projects", projectId, { status: s }, "Set project status"),
  }));
}

export function ProgressBar({ ratio, color }: { ratio: number; color?: string }) {
  return (
    <span className="progress" role="progressbar" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ transform: `scaleX(${ratio})`, background: color }} />
    </span>
  );
}
