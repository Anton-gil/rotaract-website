/**
 * What the event forms and their server actions share: limits, the shape of
 * the values that refill a form after an error, and the people to choose
 * from. No server code, so client components can import it.
 */
import type { Person } from "@/lib/people";

export const NAME_MAX = 80;
export const TAGLINE_MAX = 120;
export const VENUE_MAX = 120;
export const NOTE_MAX = 300;
export const TASK_MAX = 120;
/** A chairperson and up to two co-chairs. */
export const CHAIR_SEATS = 3;

/** Everything as typed, so a form can be refilled exactly. */
export type EventFormValues = {
  name: string;
  tagline: string;
  number: string;
  avenue: string;
  date: string;
  time: string;
  venue: string;
  /** One person id (or "") per seat. */
  chairs: string[];
  sdgs: number[];
};

export type EventFormState = { error?: string; values?: EventFormValues };

export const EMPTY_EVENT: EventFormValues = {
  name: "",
  tagline: "",
  number: "",
  avenue: "",
  date: "",
  time: "",
  venue: "",
  chairs: Array.from({ length: CHAIR_SEATS }, () => ""),
  sdgs: [],
};

export type PersonOption = { id: number; name: string };

/** Active people, by name, with their position when two share a name. */
export function personOptions(people: readonly Person[], nameOf: (p: Person) => string): PersonOption[] {
  const active = people.filter((p) => p.active);
  const count = new Map<string, number>();
  for (const p of active) count.set(nameOf(p), (count.get(nameOf(p)) ?? 0) + 1);
  return active
    .map((p) => {
      const name = nameOf(p);
      return { id: p.id, name: (count.get(name) ?? 0) > 1 && p.position ? `${name} (${p.position})` : name };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
