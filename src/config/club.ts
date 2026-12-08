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

/** "Thirai – BOLS" → "thirai-bols": the address part of an event's page. */
export function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Maps a folder name to an event slug, or null when the folder is not an
 * event. `extra` holds names of events added or renamed on the site
 * (normalized name → slug); they win over the list above.
 */
export function eventSlugFor(folderName: string, extra?: ReadonlyMap<string, string>): string | null {
  const key = normalize(folderName);
  if (!key || notEvents.has(key)) return null;
  return extra?.get(key) ?? aliasIndex.get(key) ?? (slugify(folderName) || null);
}

/** Finds the event a newsletter article is about, from its file name. */
export function eventForArticle(fileName: string, extra?: ReadonlyMap<string, string>): string | null {
  const key = normalize(fileName.replace(/\.[a-z0-9]+$/i, ""));
  let best: { slug: string; length: number } | null = null;
  for (const index of extra ? [aliasIndex, extra] : [aliasIndex]) {
    for (const [alias, slug] of index) {
      if (alias.length >= 5 && key.startsWith(alias) && (!best || alias.length > best.length)) {
        best = { slug, length: alias.length };
      }
    }
  }
  return best?.slug ?? null;
}

// ------------------------------------------------------------ planning events

/** The avenues of service an event can belong to. */
export const AVENUES = [
  { key: "club", label: "Club Service" },
  { key: "community", label: "Community Service" },
  { key: "professional", label: "Professional Development" },
  { key: "international", label: "International Service" },
  { key: "other", label: "Other" },
] as const;

export type Avenue = (typeof AVENUES)[number]["key"];

/**
 * The UN Sustainable Development Goals, with the official colour of each
 * goal's square. Reports put the chosen goals' icons on the cover.
 */
export const SDGS = [
  { n: 1, name: "No Poverty", color: "#E5243B" },
  { n: 2, name: "Zero Hunger", color: "#DDA63A" },
  { n: 3, name: "Good Health and Well-being", color: "#4C9F38" },
  { n: 4, name: "Quality Education", color: "#C5192D" },
  { n: 5, name: "Gender Equality", color: "#FF3A21" },
  { n: 6, name: "Clean Water and Sanitation", color: "#26BDE2" },
  { n: 7, name: "Affordable and Clean Energy", color: "#FCC30B" },
  { n: 8, name: "Decent Work and Economic Growth", color: "#A21942" },
  { n: 9, name: "Industry, Innovation and Infrastructure", color: "#FD6925" },
  { n: 10, name: "Reduced Inequalities", color: "#DD1367" },
  { n: 11, name: "Sustainable Cities and Communities", color: "#FD9D24" },
  { n: 12, name: "Responsible Consumption and Production", color: "#BF8B2E" },
  { n: 13, name: "Climate Action", color: "#3F7E44" },
  { n: 14, name: "Life Below Water", color: "#0A97D9" },
  { n: 15, name: "Life on Land", color: "#56C02B" },
  { n: 16, name: "Peace, Justice and Strong Institutions", color: "#00689D" },
  { n: 17, name: "Partnerships for the Goals", color: "#19486A" },
] as const;

/**
 * When each document is due, in days after the event date (negative is
 * before it). Used when nobody has set a due date by hand.
 */
export const DUE_OFFSETS: Record<DocType, number> = {
  poster: -3,
  photos: 1,
  attendance: 2,
  feedback: 2,
  report: 3,
  bills: 7,
};

/** Documents an approver checks after they're uploaded. Photos are filed without review. */
export const REVIEWED_DOCS: readonly DocType[] = ["report", "poster", "attendance", "feedback", "bills"];

/** Title-cases a folder name for events that have no entry above. */
export function displayName(folderName: string): string {
  return folderName
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}
