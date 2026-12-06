/**
 * Everything specific to Rotaract Club of LICET lives here, so the rest of
 * the portal stays generic. Folder names are matched loosely (case, spaces
 * and punctuation are ignored), and any new event folder that appears in the
 * Drive shows up automatically; entries below only add nicer names, merge
 * aliases, or change which documents an event is expected to have.
 */

export const CLUB = {
  name: "Rotaract Club of LICET",
  /** The only short form. Never "Rotaract LICET": use `name` in full or this. */
  shortName: "RAC LICET",
  college: "Loyola-ICAM College of Engineering and Technology",
  sponsor: "Rotary Club of Madras Northwest",
  district: "RID 3233",
  year: "2026-27",
  /** Files owned by an account whose name before the @ is this are club-owned. */
  clubAccountName: "rotaract",
  /** Only addresses at this domain can have an account or sign in with Google. */
  emailDomain: "licet.ac.in",
} as const;

export const DOC_TYPES = [
  { key: "report", label: "Report", short: "Report", folder: "REPORTS" },
  { key: "poster", label: "Poster", short: "Poster", folder: "POSTERS" },
  { key: "attendance", label: "Attendance", short: "Attend.", folder: "ATTENDANCE/EVENTS" },
  { key: "feedback", label: "Feedback", short: "Feedback", folder: "FEEDBACKS" },
  { key: "photos", label: "Photos", short: "Photos", folder: "MEDIA" },
  { key: "bills", label: "Bills", short: "Bills", folder: "TREASURY" },
] as const;

export type DocType = (typeof DOC_TYPES)[number]["key"];

/** Planning files per event; shown on the event page but not tracked. */
export const WORKING_FOLDER = "EVENTS";
/** Newsletter articles, matched to events by file name. */
export const NEWSLETTER_FOLDER = "LICETRONICLES";

/** Sub-folders of the document folders that are not events. */
export const NOT_EVENTS = [
  "club hours",
  "club hours 1st years",
  "introductory photoshoot obs",
  "meetings attendance",
];

type EventConfig = {
  name: string;
  tagline?: string;
  /** Other folder names used for this event. */
  aliases?: string[];
  /** Documents this event should have; defaults to all six. */
  expects?: DocType[];
};

export const EVENTS: Record<string, EventConfig> = {
  "installation-ceremony": {
    name: "11th Installation Ceremony",
    tagline: "The new board takes charge",
    aliases: ["11th installation ceremony", "installation"],
  },
  "break-the-silence": { name: "Break the Silence" },
  "canvas-and-vision": { name: "Canvas and Vision" },
  "clean-waves": { name: "Clean Waves", tagline: "Beach clean-up drive" },
  "district-assembly": {
    name: "District Assembly",
    tagline: "Hosted at Crescent College",
    aliases: ["district assembly cresecent college", "district assembly crescent college"],
    expects: ["attendance"],
  },
  "hearts-and-hands": { name: "Hearts and Hands", aliases: ["hearts n hands"] },
  kizuna: { name: "Kizuna – Beyond Borders", aliases: ["kizuna beyond borders"] },
  lumos: { name: "LUMOS", tagline: "Club orientation", aliases: ["orientation", "lumos orientation"] },
  pattasu: { name: "Pattasu" },
  "project-sudar": {
    name: "Project Sudar – Light Up a Smile",
    aliases: ["project sudar light up a smile", "project sudar"],
  },
  "rise-26": { name: "RISE'26", aliases: ["rise 26", "rise26"] },
  "rotaract-across-icam": { name: "Rotaract Across ICAM" },
  tessera: { name: "Tessera" },
  "change-exchange": {
    name: "The Change Exchange – Tokyo Edition 2.0",
    aliases: ["the change exchange tokyo edition 2.0", "the change exchange 2.0", "change exchange 2.0"],
  },
  "chennai-job-fair": { name: "The Great Chennai Job Fair" },
  "thirai-bols": { name: "Thirai – BOLS", tagline: "Board Officials Learning Seminar", aliases: ["thirai bols"] },
};

/** Lower-case letters and digits only: "THIRAI - BOLS " and "Thirai – BOLS" both become "thiraibols". */
export function normalize(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]/g, "");
}

const aliasIndex = new Map<string, string>();
for (const [slug, cfg] of Object.entries(EVENTS)) {
  aliasIndex.set(normalize(slug), slug);
  aliasIndex.set(normalize(cfg.name), slug);
  for (const alias of cfg.aliases ?? []) aliasIndex.set(normalize(alias), slug);
}
const notEvents = new Set(NOT_EVENTS.map(normalize));

/** Maps a folder name to an event slug, or null when the folder is not an event. */
export function eventSlugFor(folderName: string): string | null {
  const key = normalize(folderName);
  if (!key || notEvents.has(key)) return null;
  const known = aliasIndex.get(key);
  if (known) return known;
  return folderName
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Finds the event a newsletter article is about, from its file name. */
export function eventForArticle(fileName: string): string | null {
  const key = normalize(fileName.replace(/\.[a-z0-9]+$/i, ""));
  let best: { slug: string; length: number } | null = null;
  for (const [alias, slug] of aliasIndex) {
    if (alias.length >= 5 && key.startsWith(alias) && (!best || alias.length > best.length)) {
      best = { slug, length: alias.length };
    }
  }
  return best?.slug ?? null;
}

/** Title-cases a folder name for events that have no entry above. */
export function displayName(folderName: string): string {
  return folderName
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}
