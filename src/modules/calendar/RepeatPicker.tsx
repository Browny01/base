import { Repeat } from "lucide-react";
import { DropdownMenu, type MenuEntry } from "@/design/ui";
import { describeRecurrence } from "@/domain/recurrence";
import { parseLocalDate } from "@/domain/dates";
import type { Recurrence } from "@/domain/types";

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Preset repeat rules, shared by tasks and events. */
export function RepeatPicker({
  value,
  anchor,
  onChange,
  allowCompletion = true,
}: {
  value: Recurrence | null | undefined;
  anchor: string | null;
  onChange: (r: Recurrence | null) => void;
  allowCompletion?: boolean;
}) {
  const wd = anchor ? parseLocalDate(anchor).getDay() : new Date().getDay();
  const from = value?.from ?? "due";
  const same = (r: Recurrence | null) => JSON.stringify(r) === JSON.stringify(value ?? null);
  const opt = (label: string, r: Recurrence | null): MenuEntry => ({ label, checked: same(r), onSelect: () => onChange(r) });
  const items: MenuEntry[] = [
    opt("Doesn't repeat", null),
    { type: "separator" },
    opt("Daily", { freq: "daily", interval: 1, from }),
    opt("Every weekday", { freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5], from }),
    opt(`Weekly on ${DAY[wd]}`, { freq: "weekly", interval: 1, byWeekday: [wd], from }),
    opt(`Every 2 weeks on ${DAY[wd]}`, { freq: "weekly", interval: 2, byWeekday: [wd], from }),
    opt(`Monthly on day ${anchor ? parseLocalDate(anchor).getDate() : new Date().getDate()}`, { freq: "monthly", interval: 1, from }),
    opt("Every 3 months", { freq: "monthly", interval: 3, from }),
    opt("Yearly", { freq: "yearly", interval: 1, from }),
  ];
  if (allowCompletion && value) {
    items.push({ type: "separator" }, {
      label: "Count from completion date",
      checked: value.from === "completion",
      onSelect: () => onChange({ ...value, from: value.from === "completion" ? "due" : "completion" }),
    });
  }
  return (
    <DropdownMenu
      trigger={
        <button className="prop-btn">
          <Repeat strokeWidth={1.75} />
          {value ? describeRecurrence(value) : <span className="placeholder">Doesn't repeat</span>}
        </button>
      }
      items={items}
    />
  );
}
