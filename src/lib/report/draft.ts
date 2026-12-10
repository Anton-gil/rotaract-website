/**
 * A report being written: its shape, its limits, the sections a new one
 * starts with, and the check every save goes through. Pure, so the editor
 * and the server share it.
 */
import type { Block, Run } from "./markdown.ts";
import type { ReportInput } from "./pdf.ts";

export type DraftSection = {
  /** Made by the editor; keeps a section's place while sections move. */
  id: string;
  title: string;
  blocks: Block[];
  /** Start the section on a new page. */
  newPage: boolean;
};

/** What the editor saves. */
export type DraftContent = {
  /** Null: the event's name. */
  title: string | null;
  /** Null: the event's short description. Empty: no subtitle. */
  subtitle: string | null;
  preparedBy: number | null;
  /** The name and position the cover prints under "Prepared by". Null: as `preparedBy` is in the portal. */
  preparedName: string | null;
  preparedPosition: string | null;
  /** Null: the event's goals. */
  sdgs: number[] | null;
  /** Rough notes for the AI prompt; not printed. */
  notes: string | null;
  sections: DraftSection[];
};

export type ReportDraft = DraftContent & {
  /** Goes up with every save. */
  version: number;
  updatedBy: number | null;
  updatedAt: string;
  createdBy: number | null;
};

export const REPORT_LIMITS = {
  sections: 20,
  sectionTitle: 80,
  /** Letters in one section's text: about seven pages. */
  sectionText: 20_000,
  /** As the event form: NAME_MAX and TAGLINE_MAX. */
  title: 80,
  subtitle: 120,
  preparedName: 80,
  preparedPosition: 120,
  /** About two pages of rough notes. */
  notes: 6000,
} as const;

/** The sections a new report starts with, and what each one is for. */
export const DEFAULT_SECTIONS = [
  { title: "Introduction", hint: "What the event was, who it was for, and why the club held it." },
  { title: "Objectives", hint: "What the event set out to do. A short list works well." },
  { title: "Event proceedings", hint: "What happened, in order, from the welcome to the vote of thanks." },
  { title: "Key highlights", hint: "What stood out: guests, numbers, results, moments people will remember." },
  { title: "Conclusion", hint: "How it went, and what the club takes forward from it." },
] as const;

const GENERIC_HINT = "Write this section.";

/** The hint shown in an empty section, by its title. */
export function hintFor(title: string): string {
  const key = title.trim().toLowerCase();
  return DEFAULT_SECTIONS.find((s) => s.title.toLowerCase() === key)?.hint ?? GENERIC_HINT;
}

/** Section titles compared loosely: "Event Proceedings:" matches "event proceedings". */
export const titleKey = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function newSection(id: string, title = ""): DraftSection {
  return { id, title, blocks: [], newPage: false };
}

/** Characters, as every limit here counts them: an emoji is one, not two. */
export const charCount = (s: string) => [...s].length;

/** Characters written in a section, as the limit counts them. */
export function sectionLength(blocks: readonly Block[]): number {
  let n = 0;
  for (const b of blocks) n += b.kind === "sub" ? charCount(b.text) : b.runs.reduce((m, r) => m + charCount(r.text), 0);
  return n;
}

export function sameGoals(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

/** Someone who can be named under "Prepared by". */
export type Preparer = {
  id: number;
  name: string;
  /** As the cover prints it: "Rtr. Nikita N" (faculty without the "Rtr."). */
  printed: string;
  /** Their position, else their role: "Editorial Board Head". */
  position: string;
};

/** What the cover shows, after the event's and the preparer's own values fill any gaps. */
export type Cover = {
  title: string;
  subtitle: string;
  preparedBy: number | null;
  /** As printed: "Rtr. Nikita N", "Editorial Board Head". */
  preparedName: string;
  preparedPosition: string;
  sdgs: number[];
};

/** The cover of a draft (or of none yet), with the event's and the preparer's values where it has none. */
export function coverOf(
  draft: DraftContent | null,
  event: { name: string; tagline: string; sdgs: number[] },
  people: readonly Preparer[],
  defaultPreparer: number | null,
): Cover {
  const preparedBy = draft?.preparedBy ?? defaultPreparer;
  const person = people.find((p) => p.id === preparedBy);
  return {
    title: draft?.title ?? event.name,
    subtitle: draft?.subtitle ?? event.tagline,
    preparedBy,
    preparedName: draft?.preparedName ?? person?.printed ?? "",
    preparedPosition: draft?.preparedPosition ?? person?.position ?? "",
    sdgs: draft?.sdgs ?? event.sdgs,
  };
}

/** The PDF builder's input for a report as written. */
export function toReportInput(o: {
  cover: Cover;
  eventName: string;
  year: string;
  details: { label: string; value: string }[];
  sections: readonly DraftSection[];
}): ReportInput {
  return {
    title: o.cover.title.trim() || o.eventName,
    subtitle: o.cover.subtitle,
    preparedBy: { name: o.cover.preparedName, position: o.cover.preparedPosition, year: o.year },
    details: o.details,
    sdgs: o.cover.sdgs,
    sections: o.sections.map((s) => ({ title: s.title, body: s.blocks, newPage: s.newPage })),
  };
}

// ------------------------------------------------------------ checking a save

/** Characters that print as nothing: zero-width spaces and joiners, direction marks, C1 controls. */
const INVISIBLE = /[\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
/** Invisible characters go; line breaks, tabs and other control characters become spaces. */
const flatten = (s: string) => s.replace(INVISIBLE, "").replace(/[\u0000-\u001f\u007f]/g, " ");
/** One line of text: flattened, single spaces, trimmed. */
const oneLine = (s: string) => flatten(s).replace(/\s+/g, " ").trim();
const length = charCount;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const SECTION_ID = /^[A-Za-z0-9_-]{1,40}$/;
/** "1." to "9999.": as long a list as anyone will write. */
const MARKER = /^\d{1,4}[.)]$/;
/** Far more than any real section has; stops absurd payloads early. */
const MAX_BLOCKS = 1000;
const MAX_RUNS = 1000;

/**
 * The draft from the editor, cleaned, or what's wrong with it in words.
 * Anything malformed is a reason to reload, not something to guess at.
 */
export function cleanDraft(input: unknown): DraftContent | string {
  const RELOAD = "Something in the report didn't come through. Reload the page and try again.";
  if (!isObject(input)) return RELOAD;
  const { title, subtitle, preparedBy, sdgs, sections } = input;
  // Missing (from a page loaded before these existed) counts as null.
  const preparedName = input.preparedName ?? null;
  const preparedPosition = input.preparedPosition ?? null;
  const notes = input.notes ?? null;

  let cleanTitle: string | null = null;
  if (title !== null) {
    if (typeof title !== "string") return RELOAD;
    cleanTitle = oneLine(title) || null;
    if (cleanTitle && length(cleanTitle) > REPORT_LIMITS.title) return `Keep the title to ${REPORT_LIMITS.title} characters.`;
  }
  let cleanSubtitle: string | null = null;
  if (subtitle !== null) {
    if (typeof subtitle !== "string") return RELOAD;
    cleanSubtitle = oneLine(subtitle);
    if (length(cleanSubtitle) > REPORT_LIMITS.subtitle) return `Keep the subtitle to ${REPORT_LIMITS.subtitle} characters.`;
  }
  // A person's id: a whole number that fits the database's integer.
  if (preparedBy !== null && !(Number.isInteger(preparedBy) && (preparedBy as number) > 0 && (preparedBy as number) <= 2 ** 31 - 1)) {
    return RELOAD;
  }
  let goals: number[] | null = null;
  if (sdgs !== null) {
    if (!Array.isArray(sdgs) || sdgs.length > 17) return RELOAD;
    if (!sdgs.every((n) => Number.isInteger(n) && n >= 1 && n <= 17)) return RELOAD;
    goals = [...new Set(sdgs as number[])].sort((a, b) => a - b);
  }
  const name = optionalLine(preparedName, REPORT_LIMITS.preparedName);
  if (name === undefined) return RELOAD;
  if (name === false) return `Keep the name under “Prepared by” to ${REPORT_LIMITS.preparedName} characters.`;
  const position = optionalLine(preparedPosition, REPORT_LIMITS.preparedPosition);
  if (position === undefined) return RELOAD;
  if (position === false) return `Keep the position under “Prepared by” to ${REPORT_LIMITS.preparedPosition} characters.`;
  let cleanNotes: string | null = null;
  if (notes !== null) {
    if (typeof notes !== "string") return RELOAD;
    // Notes keep their line breaks.
    cleanNotes = notes.replace(/\r\n?/g, "\n").replace(INVISIBLE, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim() || null;
    if (cleanNotes && length(cleanNotes) > REPORT_LIMITS.notes) {
      return `Keep the notes to ${REPORT_LIMITS.notes.toLocaleString("en-IN")} characters.`;
    }
  }
  const cleanSections = readSections(sections);
  if (typeof cleanSections === "string") return cleanSections === "" ? RELOAD : cleanSections;

  return {
    title: cleanTitle,
    subtitle: cleanSubtitle,
    preparedBy: preparedBy as number | null,
    preparedName: name,
    preparedPosition: position,
    sdgs: goals,
    notes: cleanNotes,
    sections: cleanSections,
  };
}

/** A line of text that may be null: the cleaned text, null, `false` if over `max`, undefined if not text. */
function optionalLine(value: unknown, max: number): string | null | false | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = oneLine(value);
  return length(text) > max ? false : text;
}

/** The sections, cleaned; a message if one is too long, or "" if they're malformed. */
export function readSections(input: unknown): DraftSection[] | string {
  if (!Array.isArray(input) || input.length > REPORT_LIMITS.sections) {
    return Array.isArray(input) ? `A report can have at most ${REPORT_LIMITS.sections} sections.` : "";
  }
  const out: DraftSection[] = [];
  const ids = new Set<string>();
  for (const s of input) {
    if (!isObject(s) || typeof s.id !== "string" || !SECTION_ID.test(s.id) || ids.has(s.id)) return "";
    if (typeof s.title !== "string" || !Array.isArray(s.blocks)) return "";
    ids.add(s.id);
    const title = oneLine(s.title);
    if (length(title) > REPORT_LIMITS.sectionTitle) return `Keep section titles to ${REPORT_LIMITS.sectionTitle} characters.`;
    const blocks = readBlocks(s.blocks);
    if (!blocks) return "";
    if (sectionLength(blocks) > REPORT_LIMITS.sectionText) {
      const name = title ? `“${title}”` : "One section";
      return `${name} is over ${REPORT_LIMITS.sectionText.toLocaleString("en-IN")} characters. Split it into two sections.`;
    }
    out.push({ id: s.id, title, blocks, newPage: s.newPage === true });
  }
  return out;
}

function readBlocks(input: unknown[]): Block[] | null {
  if (input.length > MAX_BLOCKS) return null;
  const out: Block[] = [];
  for (const b of input) {
    if (!isObject(b)) return null;
    if (b.kind === "sub") {
      if (typeof b.text !== "string") return null;
      // No length of its own: it counts towards the section's limit.
      const text = oneLine(b.text);
      if (text) out.push({ kind: "sub", text });
      continue;
    }
    if (b.kind !== "para" && b.kind !== "bullet") return null;
    const runs = readRuns(b.runs);
    if (!runs) return null;
    if (runs.length === 0) continue;
    if (b.kind === "para") out.push({ kind: "para", runs });
    else if (typeof b.marker === "string" && MARKER.test(b.marker)) out.push({ kind: "bullet", runs, marker: b.marker });
    else out.push({ kind: "bullet", runs });
  }
  return out;
}

/** Runs of text, flattened to one line; empty when there's nothing but spaces. */
function readRuns(input: unknown): Run[] | null {
  if (!Array.isArray(input) || input.length > MAX_RUNS) return null;
  const runs: Run[] = [];
  for (const r of input) {
    if (!isObject(r) || typeof r.text !== "string") return null;
    const text = flatten(r.text);
    if (text) runs.push({ text, bold: r.bold === true, italic: r.italic === true });
  }
  return runs.some((r) => r.text.trim()) ? runs : [];
}
