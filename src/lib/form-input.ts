/**
 * Reading form fields in server actions. Every value is checked, never
 * trusted. Each reader returns the value, null for an empty field, or
 * undefined when what came in can't be right (too long, not a date, …).
 */

/** Control characters become spaces, runs of spaces become one, ends are trimmed. */
export function cleanText(value: string): string {
  return Array.from(value, (c) => (c < " " || c === "\u007f" ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** A positive whole number, or null. */
export function readId(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 ? id : null;
}

/** Cleaned text of at most `max` characters. */
export function readText(value: FormDataEntryValue | null, max: number): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = cleanText(value);
  if ([...text].length > max) return undefined;
  return text || null;
}

/** "2026-10-12" from a date field, a real day between 2000 and 2099. */
export function readDay(value: FormDataEntryValue | null): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : undefined;
}

/** "14:30" from a time field. */
export function readTime(value: FormDataEntryValue | null): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const m = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/.exec(value);
  return m ? `${m[1]}:${m[2]}` : undefined;
}

/** What was typed, cut short, for refilling a form after an error. */
export const typed = (value: FormDataEntryValue | null, max = 254): string =>
  typeof value === "string" ? value.slice(0, max) : "";
