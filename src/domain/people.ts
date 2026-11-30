import type { Interaction, InteractionKind, LocalDate, OpportunityStage, Person } from "./types";

export const PERSON_CATEGORIES = ["Personal", "Family", "Friend", "Business", "Client", "Lead", "Collaborator", "Mentor", "Investor", "Supplier"];

export const INTERACTION_KINDS: Array<{ id: InteractionKind; label: string }> = [
  { id: "meeting", label: "Meeting" },
  { id: "call", label: "Call" },
  { id: "email", label: "Email" },
  { id: "message", label: "Message" },
  { id: "note", label: "Note" },
];
export const interactionLabel = (k: InteractionKind) => INTERACTION_KINDS.find((x) => x.id === k)?.label ?? k;

export const STAGES: Array<{ id: OpportunityStage; label: string; open: boolean }> = [
  { id: "lead", label: "Lead", open: true },
  { id: "qualified", label: "Qualified", open: true },
  { id: "proposal", label: "Proposal", open: true },
  { id: "negotiation", label: "Negotiation", open: true },
  { id: "won", label: "Won", open: false },
  { id: "lost", label: "Lost", open: false },
];
export const stageLabel = (s: OpportunityStage) => STAGES.find((x) => x.id === s)?.label ?? s;
export const isOpenStage = (s: OpportunityStage) => STAGES.find((x) => x.id === s)?.open ?? true;

export const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0]![0] ?? "") + (parts.length > 1 ? parts[parts.length - 1]![0] ?? "" : "")).toUpperCase();
};

/** Stable colour per name, for avatars. */
const AVATAR = ["#5e7cf0", "#2fa57a", "#d9822b", "#c2569b", "#7a68e0", "#3497b8", "#c9a227", "#d4504a"];
export const avatarColor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return AVATAR[Math.abs(h) % AVATAR.length]!;
};

export type FollowUpState = "overdue" | "today" | "soon" | "later" | null;
export function followUpState(p: Pick<Person, "followUpDate">, todayDate: LocalDate, soonDate: LocalDate): FollowUpState {
  const d = p.followUpDate;
  if (!d) return null;
  if (d < todayDate) return "overdue";
  if (d === todayDate) return "today";
  if (d <= soonDate) return "soon";
  return "later";
}

/** Most recent interaction date per person. */
export function lastContactIndex(interactions: Iterable<Interaction>): Map<string, LocalDate> {
  const m = new Map<string, LocalDate>();
  for (const i of interactions) {
    if (i.deletedAt) continue;
    for (const pid of i.personIds) {
      const cur = m.get(pid);
      if (!cur || i.date > cur) m.set(pid, i.date);
    }
  }
  return m;
}

/** Next birthday on or after today, as a date. */
export function nextBirthday(birthday: LocalDate, todayDate: LocalDate): LocalDate {
  const y = Number(todayDate.slice(0, 4));
  const md = birthday.slice(5);
  const thisYear = `${y}-${md === "02-29" ? "02-28" : md}`;
  return thisYear >= todayDate ? thisYear : `${y + 1}-${md === "02-29" ? "02-28" : md}`;
}
