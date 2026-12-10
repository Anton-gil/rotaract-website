/**
 * Report Studio, part 3: "AI paste". The member pastes the prompt built here
 * into their own AI (ChatGPT, Gemini, Claude…) and pastes the reply back; the
 * reader turns that reply into the report's title, subtitle, goals and
 * sections. The portal never calls an AI itself.
 *
 * Replies vary, so the reader is forgiving: with or without a code block or
 * front matter, sections as "## Title", "**Title**" or, copied from a
 * rendered chat, a plain line. It never throws; what it can't use, it says in
 * `problems`, in words a member can act on.
 *
 * Pure: only the Markdown reader is imported, so it runs and can be tested anywhere.
 */
import { parseBody, plainText } from "./markdown.ts";
import type { Block } from "./markdown.ts";

/** What the AI writes where a fact the report needs is missing: "[TO FILL: number of participants]". */
export const GAP = "[TO FILL]";

export type PromptFacts = {
  eventName: string;
  /** May be "". */
  tagline: string;
  /** As the report prints them: Event no, Date, Time, Venue, Avenue, Chairpersons. */
  details: { label: string; value: string }[];
  /** The report's section titles, in order. */
  sections: string[];
  /** The member's rough notes; may be empty or long. */
  notes: string;
  /** All 17 UN Sustainable Development Goals. */
  goals: { n: number; name: string }[];
  /** Goals already ticked; may be empty. */
  picked: number[];
};

export type ReplyRead = {
  title: string | null;
  subtitle: string | null;
  /** 1–17, each once, in order; null if the reply named none. */
  sdgs: number[] | null;
  /**
   * In the reply's order. A section that matches one of the report's keeps the
   * report's title for it; one that doesn't keeps the reply's. A section that
   * appears twice comes once, its two parts one after the other. Sections with
   * nothing under them are left out, so they can't blank what's written.
   */
  sections: { title: string; blocks: Block[] }[];
  /** Plain-language notes for the member about what couldn't be read, e.g. "The reply has no sections the portal could find." */
  problems: string[];
};

// ------------------------------------------------------------ shared

/** As REPORT_LIMITS in draft.ts: a save past these is refused, so the reader warns first. */
const LIMITS = { sections: 20, sectionTitle: 80, sectionText: 20_000, title: 80, subtitle: 120 } as const;

// These are built from code points so that no invisible character sits in this file.
const ch = (n: number) => String.fromCharCode(n);
const span = (from: number, to: number) => `${ch(from)}-${ch(to)}`;
/** Line and page breaks other than "\n". */
const BREAKS = new RegExp(`[${ch(0x0b)}${ch(0x0c)}${ch(0x85)}${ch(0x2028)}${ch(0x2029)}]`, "g");
/** Characters that print as nothing: C1 controls, soft hyphens, zero-width spaces and joiners, direction marks, byte-order marks. */
const INVISIBLE = new RegExp(
  `[${span(0x80, 0x9f)}${ch(0xad)}${span(0x200b, 0x200f)}${span(0x202a, 0x202e)}${span(0x2060, 0x2064)}${span(0x2066, 0x2069)}${ch(0xfeff)}]`,
  "g",
);
/** Tabs and spaces other than " ": non-breaking, thin, ideographic… */
const SPACES = new RegExp(`[${ch(0x09)}${ch(0xa0)}${span(0x2000, 0x200a)}${ch(0x202f)}${ch(0x205f)}${ch(0x3000)}]`, "g");
/** Control characters left after the above. */
const CONTROLS = new RegExp(`[${span(0x00, 0x08)}${span(0x0e, 0x1f)}${ch(0x7f)}]`, "g");

/** "\n" line ends, plain spaces, nothing invisible; "<br>" as a line break. */
function normalise(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(BREAKS, "\n")
    .replace(INVISIBLE, "")
    .replace(SPACES, " ")
    .replace(CONTROLS, "")
    .replace(/<br\s*\/?>/gi, "\n");
}

const oneLine = (s: string) => normalise(s).replace(/\s+/g, " ").trim();
/** Characters, as the limits count them: an emoji is one, not two. */
const charCount = (s: string) => [...s].length;
const quoted = (s: string) => `“${s}”`;

function listJoin(items: readonly string[], last = "and"): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`;
}

// ------------------------------------------------------------ the prompt

/** Sections the prompt asks for as "- **Lead:** sentence" bullets. */
const LIST_SECTION = /objective|\baims?\b|highlight|takeaway/i;
const NOTES_START = "=== NOTES START ===";
const NOTES_END = "=== NOTES END ===";
/** The sections a new report starts with (DEFAULT_SECTIONS in draft.ts), for facts that give none. */
const STARTING_SECTIONS = ["Introduction", "Objectives", "Event proceedings", "Key highlights", "Conclusion"];

/** What the member pastes into their AI: the facts, their notes, the rules and the exact reply format. */
export function buildPrompt(f: PromptFacts): string {
  const name = oneLine(f.eventName ?? "");
  const tagline = oneLine(f.tagline ?? "");
  const given = (f.sections ?? []).map((s) => oneLine(s)).filter(Boolean);
  const sections = given.length > 0 ? given : STARTING_SECTIONS;
  const lists = sections.filter((s) => LIST_SECTION.test(s));
  const picked = [...new Set((f.picked ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 17))].sort((a, b) => a - b);
  const goals = [...(f.goals ?? [])].sort((a, b) => a.n - b.n).map((g) => `${g.n}. ${oneLine(g.name)}`);
  const notes = cleanNotes(f.notes ?? "");

  const p: string[] = [
    "Please write the official report of an event held by the Rotaract Club of LICET, using only the facts and notes below. Then reply in the exact format shown at the end.",
    "",
    "EVENT",
  ];
  if (name) p.push(`Name: ${name}`);
  if (tagline) p.push(`Tagline: ${tagline}`);
  for (const d of f.details ?? []) {
    const label = oneLine(d.label ?? "");
    const value = oneLine(d.value ?? "");
    if (label && value) p.push(`${label}: ${value}`);
  }

  p.push("", "NOTES FROM THE CLUB MEMBER");
  if (notes) p.push("Rough notes; everything between the two marker lines.", NOTES_START, notes, NOTES_END);
  else p.push("None were given. Write only what the event details support, and mark everything else [TO FILL: what is missing].");

  const listRule =
    lists.length > 0
      ? `${listJoin(lists)}: bullet points, each in the form "- **Short lead:** One sentence." Every other section: paragraphs of 3 to 5 sentences.`
      : `Write each section as paragraphs of 3 to 5 sentences. Where a section is naturally a list, use bullet points in the form "- **Short lead:** One sentence."`;
  p.push(
    "",
    "RULES",
    `1. Write formal report English with Indian English spelling (organised, programme, honour), in the past tense and the third person: "The club organised…". Never write "I", "we", "our" or "us". No emoji, tables or links.`,
    "2. Use only facts from the notes and the event details. Never invent names, numbers, quotes, results or guests. Where the report needs a fact that isn't given, write [TO FILL: what is missing], for example [TO FILL: number of participants]. If the notes are thin, write less rather than pad.",
    `3. Don't list the event details (event number, date, time, venue, chairpersons), and don't add "Prepared by", signatures or photo captions: the report prints those itself. You may mention the details naturally in a sentence.`,
    `4. ${listRule} Use "### " for a subheading inside a section if it helps, for example one per session.`,
    "5. Aim for about 600 to 900 words in total.",
    "6. The title is usually the event's name, at most 80 characters. The subtitle is one line, at most 120 characters.",
    "7. Choose 1 to 5 of the goals below that the event genuinely served, and give their numbers.",
    "",
    "UN SUSTAINABLE DEVELOPMENT GOALS",
    ...goals,
  );
  if (picked.length > 0) {
    const keep = picked.length === 1 ? "Keep it" : "Keep these";
    p.push(`Already ticked by the club: ${listJoin(picked.map(String))}. ${keep}, and add others only if the event clearly served them.`);
  }

  p.push(
    "",
    "REPLY FORMAT",
    'Reply with only the report, in one code block that starts with ```markdown, so it can be copied exactly. Write nothing before or after the code block. Use exactly these sections, in this order, each as a "## " heading, and add no others:',
    "",
    "```markdown",
    "---",
    `title: ${name || "<the report's title>"}`,
    `subtitle: ${tagline || "<one line about the event>"}`,
    `sdgs: [${picked.length > 0 ? picked.join(", ") : "numbers of the goals you chose"}]`,
    "---",
  );
  for (const s of sections) {
    p.push("", `## ${s}`);
    if (LIST_SECTION.test(s)) p.push("- **Short lead:** One sentence.", "- **Short lead:** One sentence.");
    else p.push("…");
  }
  p.push("```");
  return p.join("\n");
}

/** The notes with tidy line ends, and nothing that looks like the line that ends them. */
function cleanNotes(notes: string): string {
  return normalise(notes)
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => !/^\s*=+\s*notes\s+(?:start|end)\s*=+\s*$/i.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ------------------------------------------------------------ gaps

/** "[TO FILL]", "[ to fill ]", "[TO-FILL: names]", and one left open at the end of a line. */
const GAP_PATTERN = /\[\s*to[\s_\-–—]*fill\b[^\]\n]{0,500}\]?/gi;

/** How many [TO FILL] gaps the text has. */
export function countGaps(text: string): number {
  if (typeof text !== "string" || !text) return 0;
  return normalise(text).match(GAP_PATTERN)?.length ?? 0;
}

// ------------------------------------------------------------ reading the reply

/** The most of a paste that's read: far more than a report holds (20 sections of 20,000 characters). */
const MAX_REPLY = 600_000;

const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^\s*(`{3,}|~{3,})\s*$/;
/** "---", "***", "___", "===": a rule, or front matter's edge. Tested on trimmed lines. */
const RULE_LINE = /^([-*_=])(\s*\1){2,}$/;
/** What a copy of a rendered code block starts with: its language and its buttons. */
const FENCE_LABEL = /^(?:markdown|md|yaml|text|plaintext|copy code|copy|edit|code)$/i;
/** Bullets the Markdown reader doesn't know, written as "- " before it reads them. */
const OTHER_BULLETS = "+–—➢➤►▸▹▶➡✓✔✅☑→·⁃◆◇❖➔➜★☆✦✧❯";
/** One of those, perhaps with the emoji variation selector (U+FE0F) after it, as an arrow emoji has. */
const OTHER_BULLET = new RegExp(`^(\\s*)[${OTHER_BULLETS}]${ch(0xfe0f)}?\\s+`);
/** A line that starts as a bullet (numbers aside: "1. Introduction" can be a heading). */
const LIST_GLYPH = new RegExp(`^\\s*[-*•●○◦▪■‣${OTHER_BULLETS}]\\s`);
/** A list marker with nothing after it. */
const LONE_MARKER = new RegExp(`^\\s*(?:[-*•●○◦▪■‣${OTHER_BULLETS}]|\\d{1,3}[.)])\\s*$`);
/** A list marker, as the Markdown reader sees it: a bullet, or a number in group 2. */
const MARKER = /^\s*(?:([-*•●○◦▪■‣])|(\d{1,3}[.)]))\s+/;
/** "1. ", "IV. ", "2) " before a heading's words. */
const NUMBERING = /^(?:\d{1,2}|[ivx]{1,4})[.):]\s+/i;
/** "**Introduction:** text", "**Introduction**: text" or "Introduction: text". */
const INLINE_HEAD = /^(\*\*|__)?([^*_:\n]{2,60}?)\s*(?:[:：]\s*(?:\*\*|__)?|(?:\*\*|__)\s*[:：])\s*(?=\S)/;
/** A "short lead: rest" line, as a bullet reads once its bold and marker are lost in a copy. */
const LEAD = /^([^.:!?[\]*]{2,60}?):\s+(\S.*)$/;

/** A front-matter line: "title: …", "**Subtitle:** …", "SDGs: 4, 10", "- sdgs: [4]". */
const KEY =
  /^\s*(?:[-*]\s+)?[*_]{0,2}\s*(report title|title|sub-?\s?title|tagline|(?:un\s+)?(?:sdgs?|sustainable development goals?)(?:\s+(?:addressed|covered|served|mapped|met|targeted|supported|goals))?)\s*[*_]{0,2}\s*[:：=]\s*[*_]{0,2}\s*/i;
/** A key that can follow another on the same line, as rendered front matter runs together: "title: X subtitle: Y sdgs: [4]". */
const NEXT_KEY = /\s[*_]{0,2}(sub-?\s?title|sdgs?)[*_]{0,2}\s*[:：=]\s*/gi;
/** A line in a section that lists the goals: "**SDGs addressed:** SDG 4, SDG 10". */
const SDG_LINE =
  /^\s*(?:[-*•]\s+)?[*_]{0,2}\s*(?:un\s+)?(?:sdgs?|sustainable development goals?)(?:\s+(?:addressed|covered|served|mapped|met|targeted|supported|goals))?\s*[*_]{0,2}\s*[:：]\s*[*_]{0,2}/i;
/** A heading for the goals: "SDGs", "SDGs addressed", "UN Sustainable Development Goals". */
const SDG_TITLE =
  /^(?:the\s+)?(?:un\s+)?(?:sdgs?|sustainable development goals?)(?:\s+(?:addressed|covered|served|mapped|mapping|met|targeted|supported|achieved|aligned|impacted|promoted|goals))?$/i;
/** The goals by name, for a reply that names them without numbers. Life below water before clean water. */
const GOAL_WORDS: [number, RegExp][] = [
  [14, /below water|ocean|marine/i],
  [15, /on land|forest|biodiversity/i],
  [1, /poverty/i],
  [2, /hunger/i],
  [3, /health|well-?being/i],
  [4, /education/i],
  [5, /gender/i],
  [6, /water|sanitation/i],
  [7, /energy/i],
  [8, /decent work|economic growth/i],
  [9, /industry|innovation|infrastructure/i],
  [10, /inequalit/i],
  [11, /cities|communities/i],
  [12, /consumption|production/i],
  [13, /climate/i],
  [16, /peace|justice|institutions/i],
  [17, /partnership/i],
];

/** How chatter before the report starts: "Sure! Here's your report…". */
const CHATTER_START =
  /^(?:sure|certainly|of course|absolutely|okay|ok\b|great|here(?:'s|’s| is| are)|below is|please find|i(?:'ve|’ve| have| hope| can)\b|this report|based on)/i;
/** How chatter after the report starts: "Let me know if…". The report itself has no "I". */
const CHATTER_END =
  /^(?:let me know|i hope|hope this|feel free|would you like|if you(?:'d|’d| would)? like|if you want|if you need|do you want|shall i|want me to|i can\b|i(?:'ve|’ve| have)\b|happy to|please let me|notes?:|\(note|(?:report\s+)?prepared by\b)/i;
/** What the prompt's own example has for text, so a pasted-back prompt isn't taken for a report. */
const PLACEHOLDER = /^(?:…|\.{3}|short lead: one sentence\.?)$/i;

export function readReply(text: string, knownSections: string[]): ReplyRead {
  try {
    const known = Array.isArray(knownSections) ? knownSections.filter((s): s is string => typeof s === "string") : [];
    return read(typeof text === "string" ? text : "", known);
  } catch {
    return {
      title: null,
      subtitle: null,
      sdgs: null,
      sections: [],
      problems: ["The portal couldn't read this reply. Check that you pasted the AI's whole reply, or fill the sections in by hand."],
    };
  }
}

type Head = {
  title: string;
  /** The report's title for this section, or null for one the report doesn't have. */
  known: string | null;
  level: number;
  /** Text after the heading on the same line ("**Introduction:** The club…"). */
  rest: string;
};
type Chunk = { head: Head; lines: string[] };
type Part = { title: string; known: string | null; lines: string[]; hasText: boolean };
type FrontKey = "title" | "subtitle" | "sdgs";
type Front = Partial<Record<FrontKey, string>>;

function read(raw: string, knownSections: readonly string[]): ReplyRead {
  const problems: string[] = [];
  let text = raw;
  if (text.length > MAX_REPLY) {
    text = text.slice(0, MAX_REPLY);
    problems.push(`The reply is very long, so only its first ${MAX_REPLY.toLocaleString("en-IN")} characters were read.`);
  }
  const all = normalise(text).split("\n");
  if (!all.some((l) => l.trim())) {
    return { title: null, subtitle: null, sdgs: null, sections: [], problems: ["The reply is empty. Copy the AI's whole reply and paste it here."] };
  }

  const known = [...new Set(knownSections.map((s) => oneLine(s)).filter(Boolean))];
  const m = makeMatcher(known);

  // The part that holds the report: one of the code blocks, or the text around them.
  const parts = splitFences(all);
  let best = 0;
  const scores = parts.map((c) => score(c.lines, m));
  scores.forEach((s, i) => {
    if (s > scores[best]) best = i;
  });
  const region = parts[best].lines;
  const unclosed = parts[best].unclosed;

  // Sections, at the level the reply puts the report's own section titles.
  const level = sectionLevel(region, m);
  const preamble: string[] = [];
  const chunks: Chunk[] = [];
  const seen = new Set<string>();
  for (const line of region) {
    const head = sectionHead(line, m, level, seen, chunks.length > 0);
    if (head) {
      chunks.push({ head, lines: head.rest ? [head.rest] : [] });
      if (head.known) seen.add(head.known);
    } else (chunks.length > 0 ? chunks[chunks.length - 1].lines : preamble).push(line);
  }

  // Headings before the first real section: a top "# Title", or one over front matter or nothing.
  const pre: { line: string; head: boolean }[] = preamble.map((line) => ({ line, head: false }));
  const anyKnown = chunks.some((c) => c.head.known);
  let first = 0;
  while (first < chunks.length) {
    const { head, lines } = chunks[first];
    if (head.known) break;
    const top = first === 0 && head.level === 1 && (anyKnown || !chunks.slice(1).some((c) => c.head.level === 1));
    const blank = lines.every((l) => !l.trim());
    const frontish = frontLike(lines) && (first === 0 || lines.some((l) => KEY.test(l)));
    if (!top && !blank && !frontish) break;
    pre.push({ line: head.title, head: true });
    for (const line of lines) pre.push({ line, head: false });
    first++;
  }

  // Front matter: in the report's part, or failing that anywhere else in the paste.
  const used = pre.map((p) => p.head);
  let front = readFront(
    pre.map((p) => (p.head ? "" : p.line)),
    used,
  );
  if (Object.keys(front).length === 0) {
    const elsewhere = parts.filter((_, i) => i !== best).flatMap((c) => c.lines);
    front = readFront(
      elsewhere,
      elsewhere.map(() => false),
    );
  }

  // A title from a heading or a bold line, and a subtitle from the line under it.
  let titleGuess: string | null = null;
  let subtitleGuess: string | null = null;
  let afterTitle = false;
  for (let i = 0; i < pre.length; i++) {
    const t = pre[i].line.trim();
    if (pre[i].head) {
      if (!titleGuess) {
        titleGuess = t;
        afterTitle = true;
      } else if (!subtitleGuess) {
        subtitleGuess = t;
        afterTitle = false;
      }
      continue;
    }
    if (used[i] || !t) continue;
    if (RULE_LINE.test(t) || FENCE_LABEL.test(t)) {
      used[i] = true;
      continue;
    }
    const bold = /^\*\*([^*]{1,100})\*\*$/.exec(t);
    if (bold && !titleGuess) {
      titleGuess = bold[1];
      afterTitle = true;
      used[i] = true;
      continue;
    }
    const line = headingText(t);
    if (afterTitle && !subtitleGuess && line && charCount(line) <= LIMITS.subtitle && !/[.:!?]$/.test(t) && !CHATTER_START.test(line)) {
      subtitleGuess = line;
      used[i] = true;
    }
    afterTitle = false;
  }

  // What's left before the first section: chatter, or report text that missed its heading.
  const leftover = pre.filter((p, i) => !used[i] && !p.head && p.line.trim()).map((p) => p.line.trim());
  const leftoverText = plainText(leftover.join(" "));
  const leftoverWords = leftoverText.split(" ").filter(Boolean);

  // The sections, a repeated one as one.
  const body = chunks.slice(first);
  if (body.length > 0) body[body.length - 1].lines = dropChatter(body[body.length - 1].lines);
  const sectionParts: Part[] = [];
  const byKey = new Map<string, Part>();
  const twice = new Set<string>();
  let lastPart: Part | null = null;
  for (const c of body) {
    const key = c.head.known ?? `new:${words(c.head.title).join(" ") || c.head.title}`;
    const hasText = c.lines.some((l) => l.trim());
    const found = byKey.get(key);
    if (found) {
      if (found.hasText && hasText) twice.add(found.title);
      found.hasText ||= hasText;
      found.lines.push("");
      for (const line of c.lines) found.lines.push(line);
      lastPart = found;
    } else {
      const part: Part = { title: c.head.title, known: c.head.known, lines: c.lines, hasText };
      byKey.set(key, part);
      sectionParts.push(part);
      lastPart = part;
    }
  }

  // The goals: front matter, a section that lists them, or a line that does.
  const named = new Set<number>();
  const ignored = new Set<string>();
  const sdgNotes: string[] = [];
  const take = (g: Goals) => {
    g.valid.forEach((n) => named.add(n));
    g.invalid.forEach((n) => ignored.add(n));
  };
  if (front.sdgs !== undefined) take(readGoals(front.sdgs, false));
  for (const part of [...sectionParts]) {
    if (isSdgTitle(part.title)) {
      const g = readGoals(part.lines.join("\n"), true);
      if (!part.known && g.valid.length > 0) {
        take(g);
        sectionParts.splice(sectionParts.indexOf(part), 1);
        sdgNotes.push(`${quoted(part.title)} named the SDGs, so they went on the cover and the section was left out.`);
        continue;
      }
      if (part.known && named.size === 0) take(g);
    }
    for (let i = 0; i < part.lines.length; i++) {
      const k = part.lines[i].length < 1000 ? SDG_LINE.exec(part.lines[i]) : null;
      if (!k) continue;
      const g = readGoals(part.lines[i].slice(k[0].length), false);
      if (g.valid.length === 0) continue;
      take(g);
      part.lines.splice(i, 1);
      i--;
      sdgNotes.push(`The line naming the SDGs in ${quoted(part.title)} went on the cover and was left out of the text.`);
    }
  }
  const sdgs = named.size > 0 ? [...named].sort((a, b) => a - b) : null;

  // Blocks. A copy of a rendered reply has lost its Markdown, so its bullets get their bold leads back.
  const plain = !region.some((l) => l.includes("**") || l.includes("__") || /^\s*#{1,6}\s/.test(l));
  const sections: ReplyRead["sections"] = [];
  const empty: string[] = [];
  let lastBlocks: Block[] | null = null;
  let placeholders = 0;
  for (const part of sectionParts) {
    const all = toBlocks(part.lines, plain);
    const blocks = all.filter((b) => !PLACEHOLDER.test(blockText(b)));
    if (all.length > 0 && blocks.length === 0) placeholders++;
    if (blocks.length > 0) sections.push({ title: part.title, blocks });
    else empty.push(part.title);
    if (part === lastPart) lastBlocks = blocks;
  }

  // The prompt pasted back: its example, and no report.
  if (sections.length === 0 && placeholders > 0) {
    return {
      title: null,
      subtitle: null,
      sdgs: null,
      sections: [],
      problems: ["This looks like the prompt, not the AI's reply. Paste the prompt into your AI, then paste its whole reply here."],
    };
  }

  // ---- What the member should know, most important first.
  if (sectionParts.length === 0) {
    problems.push(
      "The reply has no sections the portal could find. Check that you copied the AI's whole reply, or ask it to reply again in the format the prompt shows.",
    );
  }
  if (lastPart && lastBlocks) {
    const t = quoted(lastPart.title);
    const mid = stopsMidSentence(lastBlocks);
    if (mid && unclosed) {
      problems.push(`The reply seems to have been cut off: its code block was never closed and ${t} stops mid-sentence. Ask your AI to finish the report, then paste the whole reply again.`);
    } else if (mid) {
      problems.push(`${t} stops mid-sentence, so the reply may have been cut off. Check the end of that section.`);
    } else if (unclosed) {
      problems.push(`The reply's code block was never closed, so its end may be missing. Check that ${t} ends where it should.`);
    }
  }
  if (sectionParts.length > 0) {
    const missing = known.filter((t) => !seen.has(t) && !isSdgTitle(t)).map(quoted);
    if (missing.length === 1) problems.push(`The reply has no ${missing[0]} section.`);
    else if (missing.length > 1) problems.push(`The reply has no ${listJoin(missing, "or")} sections.`);
  }
  if (empty.length === 1) problems.push(`${quoted(empty[0])} has nothing under it in the reply, so it was left out.`);
  else if (empty.length > 1) problems.push(`${listJoin(empty.map(quoted))} have nothing under them in the reply, so they were left out.`);
  if (twice.size === 1) problems.push(`${quoted([...twice][0])} appears twice in the reply; both parts were kept, one after the other.`);
  else if (twice.size > 1) problems.push(`${listJoin([...twice].map(quoted))} each appear twice in the reply; both parts of each were kept, one after the other.`);
  if (known.length > 0) {
    const added = sections.filter((s) => !known.includes(s.title)).map((s) => quoted(s.title));
    if (added.length === 1) problems.push(`${added[0]} isn't one of the report's sections; it was kept as a new section.`);
    else if (added.length > 1) problems.push(`${listJoin(added)} aren't among the report's sections; they were kept as new sections.`);
  }
  if (ignored.size > 0) {
    const list = [...ignored];
    problems.push(
      list.length === 1
        ? `SDG ${list[0]} isn't one of the 17 goals, so it was left out.`
        : `SDGs ${listJoin(list)} aren't among the 17 goals, so they were left out.`,
    );
  } else if (front.sdgs !== undefined && named.size === 0) {
    problems.push("The reply's SDGs couldn't be read, so none were taken from it.");
  }
  problems.push(...new Set(sdgNotes));
  if (sections.length > 0 && leftoverWords.length >= 20 && !CHATTER_START.test(leftover[0])) {
    problems.push(
      `Some text before the first section isn't under any section heading, so it was left out: ${quoted(`${leftoverWords.slice(0, 10).join(" ")}…`)}`,
    );
  }

  const title = cleanValue(front.title) ?? cleanValue(titleGuess);
  const subtitle = cleanValue(front.subtitle) ?? cleanValue(subtitleGuess);
  if (title && charCount(title) > LIMITS.title) problems.push(`The title is over ${LIMITS.title} characters; shorten it before saving.`);
  if (subtitle && charCount(subtitle) > LIMITS.subtitle) problems.push(`The subtitle is over ${LIMITS.subtitle} characters; shorten it before saving.`);
  if (sections.length > LIMITS.sections) problems.push(`The reply has ${sections.length} sections; a report can have at most ${LIMITS.sections}.`);
  for (const s of sections) {
    if (charCount(s.title) > LIMITS.sectionTitle) {
      problems.push(`The section title ${quoted(s.title)} is over ${LIMITS.sectionTitle} characters; shorten it before saving.`);
    }
    if (textLength(s.blocks) > LIMITS.sectionText) {
      problems.push(`${quoted(s.title)} is over ${LIMITS.sectionText.toLocaleString("en-IN")} characters; split it into two sections before saving.`);
    }
  }

  return { title, subtitle, sdgs, sections, problems };
}

// ------------------------------------------------------------ code blocks

type FencePart = { lines: string[]; unclosed: boolean };

/** Each code block's lines, then everything outside them. */
function splitFences(all: readonly string[]): FencePart[] {
  const parts: FencePart[] = [];
  const outside: string[] = [];
  let open: { mark: string; size: number; lines: string[] } | null = null;
  for (const line of all) {
    if (open) {
      const close = line.length < 200 ? FENCE_CLOSE.exec(line) : null;
      if (close && close[1][0] === open.mark && close[1].length >= open.size) {
        parts.push({ lines: open.lines, unclosed: false });
        open = null;
      } else open.lines.push(line);
      continue;
    }
    const start = line.length < 200 ? FENCE_OPEN.exec(line) : null;
    // "```" with more backticks after it is inline code, not a block.
    if (start && !(start[1][0] === "`" && start[2].includes("`"))) open = { mark: start[1][0], size: start[1].length, lines: [] };
    else outside.push(line);
  }
  if (open) parts.push({ lines: open.lines, unclosed: true });
  parts.push({ lines: outside, unclosed: false });
  return parts;
}

/** How much a part looks like the report: its section headings most, front matter, then length (so a filled report beats a copied template). */
function score(lines: readonly string[], m: Matcher): number {
  let heads = 0;
  let keys = 0;
  let count = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    count += t.split(" ").length;
    if (t.length > 200) continue;
    if (/^#{1,6}\s+\S/.test(t)) heads++;
    if (m.find(headingText(t.replace(/^#+/, "")), "near")) heads++;
    else if (KEY.test(t)) keys++;
  }
  return heads * 5 + Math.min(keys, 3) * 2 + Math.min(Math.floor(count / 40), 25);
}

// ------------------------------------------------------------ section headings

type Matcher = {
  /**
   * The report's title for a heading's text, or null. "exact": the same words,
   * give or take case, punctuation and plurals. "near": also the same main
   * words ("Highlights" for "Key highlights"). "wide": also one word more
   * ("Summary and conclusion").
   */
  find(text: string, how: "exact" | "near" | "wide"): string | null;
};

/** Words that don't tell one section from another. */
const STOP_WORDS = new Set(["a", "an", "the", "of", "and", "for", "to", "in", "on", "at", "with", "our", "its", "event", "events", "key", "main", "major", "brief", "programme", "program"]);
const SYNONYMS = new Map([
  ["aim", "objective"],
  ["concluding", "conclusion"],
]);

const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/** Lower-case words, singular, without punctuation. */
function words(s: string): string[] {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map(singular);
}

function coreWords(w: readonly string[]): string[] {
  return [...new Set(w.map((x) => SYNONYMS.get(x) ?? x).filter((x) => !STOP_WORDS.has(x)))].sort();
}

function makeMatcher(known: readonly string[]): Matcher {
  const entries: { title: string; key: string; core: string[] }[] = [];
  for (const title of known) {
    const w = words(title);
    const key = w.join(" ");
    if (key && !entries.some((e) => e.key === key)) entries.push({ title, key, core: coreWords(w) });
  }
  return {
    find(text, how) {
      if (!text || text.length > 100) return null;
      const w = words(text);
      if (w.length === 0) return null;
      const key = w.join(" ");
      const exact = entries.find((e) => e.key === key);
      if (exact || how === "exact") return exact?.title ?? null;
      const core = coreWords(w);
      if (core.length === 0) return null;
      const same = entries.filter((e) => e.core.length > 0 && e.core.join(" ") === core.join(" "));
      if (same.length === 1) return same[0].title;
      if (same.length > 1 || how !== "wide") return null;
      const wider = entries.filter((e) => e.core.length > 0 && core.length === e.core.length + 1 && e.core.every((x) => core.includes(x)));
      return wider.length === 1 ? wider[0].title : null;
    },
  };
}

/** What a heading can end with; anything else at its end (a colon, a star, an emoji) goes. */
const HEADING_END = /[\p{L}\p{N}?!)\]"'”’]/u;

/**
 * A heading's words: no Markdown, closing hashes, numbering, or symbols and
 * emoji at either end ("🎯 Objectives:"). Only the start of a long line is looked at.
 */
function headingText(s: string): string {
  const t = plainText(s.slice(0, 300).replace(/\s#+\s*$/, "")).replace(/^[^\p{L}\p{N}"'“‘([]+/u, "");
  // Trimmed by hand: a "[…]+$" pattern takes quadratic time on a long run of those characters.
  let end = t.length;
  while (end > 0 && !HEADING_END.test(t[end - 1])) end--;
  return t.slice(0, end).replace(NUMBERING, "").trim();
}

const isSdgTitle = (title: string) => SDG_TITLE.test(headingText(title));

/** The "#" level the reply gives the report's own section titles; "##" if it gives none. */
function sectionLevel(lines: readonly string[], m: Matcher): number {
  let level = 0;
  for (const line of lines) {
    const t = line.trim();
    if (t.length > 200) continue;
    const h = /^(#{1,6})\s/.exec(t);
    if (h && (level === 0 || h[1].length < level) && m.find(headingText(t.slice(h[1].length)), "wide")) level = h[1].length;
  }
  return level || 2;
}

/**
 * The section a line starts, if it starts one. "## Title" at the section level
 * always does (a title the report doesn't have makes a new section); deeper
 * ones only for one of the report's titles not yet started, else they're
 * subheadings. "**Title**", "Title:" or a plain line does for the report's titles.
 */
function sectionHead(line: string, m: Matcher, level: number, seen: ReadonlySet<string>, inBody: boolean): Head | null {
  const t = line.trim();
  if (!t) return null;
  // "SDGs addressed" starts a section of its own once sections have begun; before them, "sdgs:" is front matter.
  const sdgHead = (text: string): Head | null => (inBody && isSdgTitle(text) ? { title: text, known: null, level, rest: "" } : null);
  const match = (text: string, how: "exact" | "near" | "wide") => {
    const known = m.find(text, how);
    // A loose match to a section already started is something else: "Guest introduction" in the proceedings.
    if (known && seen.has(known) && m.find(text, "exact") !== known) return null;
    return known;
  };
  if (t.length <= 200) {
    const hash = /^#{1,6}/.exec(t);
    if (hash) {
      const n = hash[0].length;
      const text = headingText(t.slice(n));
      if (!text) return null;
      const deeper = n > level;
      const known = match(text, deeper ? "exact" : "wide");
      if (known && !(deeper && seen.has(known))) return { title: known, known, level: n, rest: "" };
      // "#hashtag" isn't a heading.
      if (deeper || !/^#{1,6}\s/.test(t)) return null;
      return { title: text, known: null, level: n, rest: "" };
    }
    const bold = /^(\*{2,3}|_{2,3})(.+?)\1\s*[:：]?$/.exec(t);
    if (bold) {
      const text = headingText(bold[2]);
      const known = match(text, "near");
      if (known) return { title: known, known, level, rest: "" };
      return sdgHead(text);
    }
    if (!LIST_GLYPH.test(t) && t.length <= 100) {
      const text = headingText(t);
      const known = match(text, "near");
      if (known) return { title: known, known, level, rest: "" };
      const sdg = sdgHead(text);
      if (sdg) return sdg;
    }
  }
  if (!LIST_GLYPH.test(t)) {
    const lead = INLINE_HEAD.exec(t);
    if (lead) {
      const known = m.find(headingText(lead[2]), "exact");
      if (known && !seen.has(known)) return { title: known, known, level, rest: t.slice(lead[0].length) };
    }
  }
  return null;
}

// ------------------------------------------------------------ front matter

function frontKey(key: string): FrontKey {
  if (/sub|tagline/i.test(key)) return "subtitle";
  return /title/i.test(key) ? "title" : "sdgs";
}

/** Lines that hold front matter and nothing else, give or take one short line (a subtitle under a title). */
function frontLike(lines: readonly string[]): boolean {
  let other = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t || RULE_LINE.test(t) || FENCE_LABEL.test(t) || KEY.test(t) || /^[-*•]\s+\d/.test(t)) continue;
    if (++other > 1 || t.length > LIMITS.subtitle || /[.!?]$/.test(t)) return false;
  }
  return true;
}

/** "title", "subtitle" and "sdgs" from lines of front matter, first of each; marks the lines it used. */
function readFront(lines: readonly string[], used: boolean[]): Front {
  const front: Front = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 5000) continue;
    const k = KEY.exec(line);
    if (!k) continue;
    used[i] = true;
    const pairs = splitKeys(frontKey(k[1]), line.slice(k[0].length));
    // A value on the lines below: "sdgs:" then "  - 4", or "title: >" then indented text.
    const last = pairs[pairs.length - 1];
    if (/^(?:[>|][-+]?)?$/.test(last[1].trim())) {
      const more: string[] = [];
      while (i + 1 < lines.length && /^\s+\S|^\s*[-*•]\s+\S/.test(lines[i + 1]) && !KEY.test(lines[i + 1])) {
        i++;
        used[i] = true;
        more.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
      }
      last[1] = more.join(last[0] === "sdgs" ? ", " : " ");
    }
    for (const [key, value] of pairs) if (front[key] === undefined) front[key] = value;
  }
  return front;
}

/** "X subtitle: Y sdgs: [4]" after "title:" as three values. */
function splitKeys(key: FrontKey, rest: string): [FrontKey, string][] {
  const out: [FrontKey, string][] = [];
  let current = key;
  let from = 0;
  for (const m of rest.matchAll(NEXT_KEY)) {
    const at = m.index ?? 0;
    out.push([current, rest.slice(from, at)]);
    current = frontKey(m[1]);
    from = at + m[0].length;
  }
  out.push([current, rest.slice(from)]);
  return out;
}

/** A title or subtitle as one clean line; null for nothing, or a placeholder like "<title>". */
function cleanValue(value: string | null | undefined): string | null {
  if (value == null) return null;
  let s = oneLine(value).slice(0, 500);
  const q = /^(["'“‘])(.*)(["'”’])$/.exec(s);
  if (q) s = q[2].trim();
  s = plainText(s)
    .replace(/^[*_\s]+/, "")
    .replace(/[*_\s]+$/, "");
  if (!s || /^<[^>]*>$/.test(s) || /^(?:\.{3}|…|n\/?a|none|null|tbd|-)$/i.test(s)) return null;
  return s;
}

type Goals = { valid: number[]; invalid: string[] };

/**
 * The goal numbers in a value ("[4, 10]", "SDG 4, SDG 10", "4 (Quality
 * Education)"; 4.7 is goal 4), or by name when it gives no numbers. In a
 * section (`strict`), only numbers after "SDG" or "Goal", or starting a line,
 * so "120 students" isn't read as a goal.
 */
function readGoals(text: string, strict: boolean): Goals {
  const s = text.slice(0, 5000);
  const tokens: string[] = [];
  if (strict) {
    for (const m of s.matchAll(/\b(?:sdgs?|goals?)\s*(?:no\.?|number|#)?\s*[-:#]?\s*(\d{1,3}(?:\.\d+)?)/gi)) tokens.push(m[1]);
    if (tokens.length === 0) for (const m of s.matchAll(/^\s*(?:[-*•]\s*)?(\d{1,2})\b(?!\.\d)/gm)) tokens.push(m[1]);
  } else tokens.push(...(s.match(/\d+(?:\.\d+)?/g) ?? []));

  const valid = new Set<number>();
  const invalid = new Set<string>();
  for (const token of tokens.slice(0, 50)) {
    const whole = token.split(".")[0];
    const n = Number.parseInt(whole, 10);
    if (n >= 1 && n <= 17) valid.add(n);
    else invalid.add(whole.length > 4 ? `${whole.slice(0, 4)}…` : whole);
  }
  if (tokens.length === 0) {
    for (const part of s.split(/[,;/|\n]+/)) {
      const hit = GOAL_WORDS.find(([, re]) => re.test(part));
      if (hit) valid.add(hit[0]);
    }
  }
  return { valid: [...valid].sort((a, b) => a - b), invalid: [...invalid] };
}

// ------------------------------------------------------------ section text

/** The section's lines as blocks. */
function toBlocks(lines: readonly string[], plain: boolean): Block[] {
  // A table's header row (the row above "|---|---|") names its columns; the rows below keep the facts.
  const cleaned = lines.map((l, i) => (TABLE_ROW.test(l) && i + 1 < lines.length && isTableRule(lines[i + 1]) ? "" : cleanLine(l)));
  // A marker alone on its line, with its text on the next, as some copies come out.
  let rows: string[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const r = cleaned[i];
    if (!LONE_MARKER.test(r)) {
      rows.push(r);
      continue;
    }
    let j = i + 1;
    while (j < cleaned.length && !cleaned[j].trim()) j++;
    if (j < cleaned.length && !LONE_MARKER.test(cleaned[j]) && !/^\s*#/.test(cleaned[j])) {
      rows.push(`${r.trim()} ${cleaned[j].trim()}`);
      i = j;
    }
  }
  // A bold line on its own is a subheading: "**Session 1: Keynote**".
  rows = rows.map((r) => {
    const b = /^\s*\*\*([^*[][^*]{0,79})\*\*\s*[:：]?\s*$/.exec(r);
    return b && !/[.!?]$/.test(b[1].trim()) ? `### ${b[1].trim().replace(/[:：]$/, "")}` : r;
  });
  if (plain) rows = restoreLeads(rows);
  // Each line a paragraph or item of its own: replies don't wrap their lines,
  // and a copy of a rendered reply puts a paragraph on each. Indented lines carry on the one above.
  const out: string[] = [];
  for (const r of rows) {
    const goesOn = /^\s/.test(r) && !MARKER.test(r);
    if (r.trim() && out.length > 0 && out[out.length - 1].trim() && !goesOn) out.push("");
    out.push(r);
  }
  return parseBody(out.join("\n"));
}

const ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["#39", "'"],
  ["apos", "'"],
  ["nbsp", " "],
]);

const TABLE_ROW = /^\s*\|.*\|\s*$/;
/** "|---|:--:|": a table's rule. (Two patterns, as one with "-" in the middle backtracks badly on a long line.) */
const isTableRule = (s: string) => /^[\s|:-]+$/.test(s) && s.includes("-");

/** Markdown the report doesn't use, made into what it does: links to their text, quotes and tables to plain lines, "__" to "**". */
function cleanLine(line: string): string {
  let s = line;
  // Fences inside the report, and the "===" under a heading written the old way.
  if (/^\s*(?:`{3,}|~{3,})/.test(s) || /^\s*=+\s*$/.test(s)) return "";
  s = s.replace(/^\s*(?:>\s?)+/, "");
  if (TABLE_ROW.test(s)) {
    if (isTableRule(s)) return "";
    const cells = s.trim().slice(1, -1).split("|").map((c) => c.trim()).filter(Boolean);
    return cells.length > 0 ? `- ${cells.join(" – ")}` : "";
  }
  s = s
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES.get(e) ?? "")
    .replace(/!\[[^\]\n]{0,300}\]\([^)\n]{0,1000}\)/g, "")
    .replace(/\[([^\]\n]{1,300})\]\([^)\s]{1,1000}(?:\s+"[^"\n]{0,300}")?\)/g, "$1")
    .replace(/<(https?:\/\/[^>\s]{1,1000})>/g, "$1")
    .replace(/<\/?(?:b|strong)>/gi, "**")
    .replace(/<\/?(?:i|em)>/gi, "*")
    .replace(/<\/?(?:u|span|p|div|sup|sub|small|mark|hr)\b[^>\n]{0,200}>/gi, "")
    .replace(/`{1,3}([^`\n]{1,300})`{1,3}/g, "$1")
    .replace(/~~([^~\n]{1,300})~~/g, "$1")
    .replace(/(^|[^\w])__([^_\n]{1,300}?)__(?!\w)/g, "$1**$2**")
    .replace(/(^|[^\w*])_([^_\n]{1,300}?)_(?!\w)/g, "$1*$2*")
    // Backslash escapes the report doesn't need; "\*" stays for the Markdown reader.
    .replace(/\\([`_{}()#+.!>|~<[\]-])/g, "$1")
    .replace(OTHER_BULLET, "$1- ");
  return s;
}

/**
 * In a copy of a rendered reply, "- **Lead:** sentence" bullets arrive as
 * "Lead: sentence" lines. Where most of a section's lines read so, they're
 * made bullets with bold leads again.
 */
function restoreLeads(rows: readonly string[]): string[] {
  let total = 0;
  let leads = 0;
  const found = rows.map((r) => {
    if (!r.trim() || /^\s*#/.test(r)) return null;
    total++;
    const mk = MARKER.exec(r);
    const lead = LEAD.exec((mk ? r.slice(mk[0].length) : r).trim());
    if (!lead || lead[1].trim().split(/\s+/).length > 8) return null;
    leads++;
    return `${mk?.[2] ?? "-"} **${lead[1].trim()}:** ${lead[2]}`;
  });
  if (leads < 2 || leads * 3 < total * 2) return [...rows];
  return rows.map((r, i) => found[i] ?? r);
}

/** The last lines of the reply if they're the AI talking ("Let me know if…") rather than the report. */
function dropChatter(lines: readonly string[]): string[] {
  let end = lines.length;
  while (end > 0) {
    const t = lines[end - 1].trim().replace(/^[*_>\s]+/, "");
    if (!t || RULE_LINE.test(t) || FENCE_LABEL.test(t) || CHATTER_END.test(t)) end--;
    else break;
  }
  return lines.slice(0, end);
}

const blockText = (b: Block) => (b.kind === "sub" ? b.text : b.runs.map((r) => r.text).join("")).trim();
const ENDS_SENTENCE = /[.!?…:;"”’')\]]$/;

/** Whether a section's text stops mid-sentence, as a reply that was cut off does. */
function stopsMidSentence(blocks: readonly Block[]): boolean {
  const last = blocks[blocks.length - 1];
  if (!last) return false;
  if (last.kind === "sub") return true;
  if (ENDS_SENTENCE.test(blockText(last))) return false;
  if (last.kind === "para") return true;
  // Bullets may have no full stops; only one that breaks the pattern of those above it counts.
  const others = blocks.filter((b) => b.kind === "bullet" && b !== last);
  return others.length > 0 && others.filter((b) => ENDS_SENTENCE.test(blockText(b))).length * 2 > others.length;
}

function textLength(blocks: readonly Block[]): number {
  let n = 0;
  for (const b of blocks) n += b.kind === "sub" ? charCount(b.text) : b.runs.reduce((m, r) => m + charCount(r.text), 0);
  return n;
}
