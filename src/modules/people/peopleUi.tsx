import type { MenuEntry } from "@/design/ui";
import { patchRecord, useData } from "@/data/store";
import { avatarColor, initials, PERSON_CATEGORIES } from "@/domain/people";
import type { Person } from "@/domain/types";

export function Avatar({ person, size }: { person: Pick<Person, "id" | "name" | "kind">; size?: "lg" }) {
  return (
    <span className="mod-avatar" data-size={size} data-org={person.kind === "organisation" || undefined} style={{ "--av": avatarColor(person.id) } as React.CSSProperties} aria-hidden>
      {initials(person.name)}
    </span>
  );
}

/** Built-in categories plus any custom ones used in this workspace. */
export function allCategories(): string[] {
  const set = new Set(PERSON_CATEGORIES);
  for (const p of useData.getState().tables.people.values()) if (!p.deletedAt) for (const c of p.categories) set.add(c);
  return [...set];
}

export function categoryMenu(p: Person): MenuEntry[] {
  return allCategories().map((c) => ({
    label: c,
    checked: p.categories.includes(c),
    onSelect: () => patchRecord("people", p.id, { categories: p.categories.includes(c) ? p.categories.filter((x) => x !== c) : [...p.categories, c] }, "Edit categories"),
  }));
}
