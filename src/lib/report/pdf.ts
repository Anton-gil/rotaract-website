/**
 * Report PDFs on the club's template. The template's first page is the cover
 * and its second the content page; every page of a report is a copy of one of
 * them with the report drawn on top, so the logos, laurels and letterhead stay
 * sharp and the file stays small.
 *
 * Runs in the browser and in Node: the template, fonts and icons come in as
 * bytes, and it imports only pdf-lib and the Markdown reader.
 *
 * Measurements are in points from the top of the page and fit the template in
 * public/report/template.pdf (A4, 595.5 × 842.2). Change them with it.
 */
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type Color, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { parseBody, plainText, type Block, type Run } from "./markdown.ts";

export type ReportSection = {
  title: string;
  /** Markdown, or blocks from the editor. */
  body: string | Block[];
  /** Start the section on a new page. */
  newPage?: boolean;
};

/** Filled in while the report is built. */
export type ReportLayout = {
  /** The page each section starts on (1 is the cover), or null for a section left out. */
  sectionPages: (number | null)[];
};

export type ReportInput = {
  title: string;
  subtitle: string;
  preparedBy: { name: string; position: string; year: string };
  /** "Event no", "Date", … in the order they print. Empty values are left out. */
  details: { label: string; value: string }[];
  sdgs: number[];
  /** Sections with nothing written in them are left out. */
  sections: ReportSection[];
};

export type FontKey = "regular" | "italic" | "medium" | "semibold" | "bold" | "boldItalic";

/** Files in public/report/fonts. */
export const FONT_FILES: Record<FontKey, string> = {
  regular: "Poppins-Regular.ttf",
  italic: "Poppins-Italic.ttf",
  medium: "Poppins-Medium.ttf",
  semibold: "Poppins-SemiBold.ttf",
  bold: "Poppins-Bold.ttf",
  boldItalic: "Poppins-BoldItalic.ttf",
};

/** File in public/report/sdg for goal `n` (1–17). */
export const sdgFile = (n: number) => `sdg-${String(n).padStart(2, "0")}.jpg`;

export type ReportAssets = {
  template: Uint8Array;
  fonts: Record<FontKey, Uint8Array>;
  /** The icons of the goals in the report, by number. */
  sdgIcons: Map<number, Uint8Array>;
};

/** Type sizes in points. Body, subheadings and section headings are the club's rule: 14, 18, 20 and up. */
export const REPORT_SIZES = { body: 14, subheading: 18, heading: 22, title: 40, subtitle: 22, prepared: 18 } as const;

const hex = (h: string): Color =>
  rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex("#1B1B1B");
const GOLD = hex("#DDA93A");
/** The cover band's own colour, measured from the template, so a taller band is seamless. */
const MAROON = hex("#660E0D");

/** Where things go on the cover. */
const COVER = {
  /** Below the laurels. */
  top: 396,
  /** The "Prepared by" block ends here, above the maroon band. */
  preparedBottom: 702,
  left: 40,
  sideMargin: 40,
  /** The smallest the title and subtitle get before long ones are cut short. */
  minTitle: 18,
  minSubtitle: 12,
  /**
   * The maroon band for the SDG icons, and the space kept above and below two
   * rows of them; the band grows upward to make that room.
   */
  band: { top: 716, bottom: 824, margin: 16 },
};

/** The text area of a content page: below the letterhead's gold edge, above the bottom margin. */
const CONTENT = { top: 214, bottomMargin: 58, left: 57, right: 57 };

const LEAD = { body: 1.5, heading: 1.3, sub: 1.35 };
const BULLET_INDENT = 22;

type Fonts = Record<FontKey, PDFFont>;
type Keep = (s: string) => string;
type Piece = { text: string; font: PDFFont; width: number };
type Word = { pieces: Piece[]; width: number };
type Line = { words: Word[]; width: number; last: boolean };

/**
 * The bytes in an array of their own. pdf-lib reads some inputs from the start
 * of the underlying buffer, which goes wrong for a view into a bigger one (as
 * Node's file reads can be).
 */
const own = (bytes: Uint8Array) =>
  bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : new Uint8Array(bytes);

/** Builds the report. Returns the PDF's bytes; `layout`, if given, says where things went. */
export async function buildReport(input: ReportInput, assets: ReportAssets, layout?: ReportLayout): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = Object.fromEntries(
    await Promise.all(
      (Object.keys(FONT_FILES) as FontKey[]).map(async (k) => [
        k,
        await doc.embedFont(own(assets.fonts[k]), { subset: true }),
      ]),
    ),
  ) as Fonts;
  const [coverTemplate, pageTemplate] = await doc.embedPdf(own(assets.template), [0, 1]);
  const W = coverTemplate.width;
  const H = coverTemplate.height;

  const keep = characterFilter(fonts.regular);
  const goals = [...new Set(input.sdgs)].filter((n) => n >= 1 && n <= 17).sort((a, b) => a - b);
  const icons: PDFImage[] = [];
  for (const n of goals) {
    const bytes = assets.sdgIcons.get(n);
    if (bytes) icons.push(await doc.embedJpg(own(bytes)));
  }

  // The cover. Two rows of goals need a taller band: it grows upward, and "Prepared by" moves up with it.
  const cover = doc.addPage([W, H]);
  cover.drawPage(coverTemplate, { x: 0, y: 0, width: W, height: H });
  const band = sdgLayout(icons.length, W);
  const grown = COVER.band.top - band.top;
  if (grown > 0) {
    // Half a point into the template's band, so no hairline shows at the join.
    cover.drawRectangle({ x: 0, y: H - (COVER.band.top + 0.5), width: W, height: grown + 0.5, color: MAROON });
  }
  drawCover(cover, input, fonts, keep, W, H, COVER.preparedBottom - grown);
  drawSdgBand(cover, icons, W, H, band);

  // The content pages.
  const width = W - CONTENT.left - CONTENT.right;
  const blocks: Laid[] = [];
  const details = input.details
    .map((d) => ({ label: withoutColon(keep(d.label).trim()), value: keep(d.value).trim() }))
    .filter((d) => d.label && d.value);
  if (details.length > 0) {
    blocks.push(heading("Event details", fonts, width));
    details.forEach((d, i) =>
      blocks.push(
        textBlock(
          [
            { text: `${d.label.toUpperCase()}: `, bold: true, italic: false },
            { text: d.value, bold: false, italic: false },
          ],
          { fonts, keep, width, justify: false, before: i === 0 ? 0 : 2, after: 2 },
        ),
      ),
    );
  }
  if (layout) layout.sectionPages = input.sections.map(() => null);
  for (const [index, section] of input.sections.entries()) {
    const body = typeof section.body === "string" ? parseBody(section.body) : section.body;
    const numberIndent = listIndent(body, fonts.regular);
    const content: Laid[] = [];
    for (const b of body) {
      if (b.kind === "sub") {
        const text = keep(b.text).trim();
        if (text) content.push(subheading(text, fonts, width));
      } else if (b.kind === "para") {
        content.push(textBlock(b.runs, { fonts, keep, width, justify: true, before: 0, after: 10 }));
      } else {
        const list = b.marker ? { marker: b.marker, indent: numberIndent } : { marker: "•", indent: BULLET_INDENT };
        content.push(textBlock(b.runs, { fonts, keep, width, justify: true, before: 0, after: 7, list }));
      }
    }
    // A section with nothing printable (empty, or only characters the font can't draw) is left out.
    const printed = content.filter((c) => c.lines > 0);
    if (printed.length === 0) continue;
    const title = withoutColon(keep(plainText(section.title)).trim());
    const first = title ? heading(title, fonts, width) : gap(16);
    first.breakBefore = section.newPage === true;
    if (layout) first.onPlace = (page) => (layout.sectionPages[index] = page);
    blocks.push(first, ...printed);
  }
  const flow = startFlow(doc, (page) => page.drawPage(pageTemplate, { x: 0, y: 0, width: W, height: H }), W, H);
  flowBlocks(flow, blocks);

  doc.setTitle(`${keep(input.title).trim() || "Event"} report`);
  doc.setAuthor("Rotaract Club of LICET");
  doc.setCreator("RAC LICET portal");
  doc.setProducer("RAC LICET portal");
  doc.setLanguage("en-IN");
  return doc.save();
}

/** "Date:" → "Date", so the colon the report adds isn't doubled. */
const withoutColon = (s: string) => s.replace(/\s*[:：]+$/, "");

// ------------------------------------------------------------ cover

/** `preparedBottom`: where the "Prepared by" block ends, above the band. */
function drawCover(page: PDFPage, input: ReportInput, fonts: Fonts, keep: Keep, W: number, H: number, preparedBottom: number) {
  const size = REPORT_SIZES.prepared;
  const lead = size * 1.5;
  const maxWidth = W - 2 * COVER.sideMargin;

  // "Prepared by" at the bottom left. A long name or position wraps onto a second line, then is cut short.
  const prepared = [
    { text: "PREPARED BY :", font: fonts.semibold, underline: true, most: 1 },
    { text: input.preparedBy.name, font: fonts.regular, underline: false, most: 2 },
    { text: input.preparedBy.position, font: fonts.regular, underline: false, most: 2 },
    { text: input.preparedBy.year, font: fonts.regular, underline: false, most: 1 },
  ].flatMap((l) =>
    clampLines(wrapPlain(keep(l.text).trim(), l.font, size, maxWidth), l.most, l.font, size, maxWidth).map((text) => ({
      ...l,
      text,
    })),
  );
  const preparedTop = preparedBottom - prepared.length * lead;
  prepared.forEach((l, i) => {
    const baseline = H - (preparedTop + i * lead + baselineOffset(l.font, size, lead));
    page.drawText(l.text, { x: COVER.left, y: baseline, size, font: l.font, color: INK });
    if (l.underline) underline(page, COVER.left, baseline, l.font.widthOfTextAtSize(l.text, size), INK);
  });

  // Title and subtitle: as large as fits between the laurels and "Prepared by", centred in that space.
  const room = preparedTop - 18 - COVER.top;
  const title = keep(input.title).trim();
  const subtitle = keep(input.subtitle).trim();
  const measure = (titleLines: string[], ts: number, subLines: string[], ss: number) =>
    titleLines.length * ts * LEAD.heading + (subLines.length ? 10 + subLines.length * ss * LEAD.sub : 0);
  let fit = { titleLines: [] as string[], titleSize: 0, subLines: [] as string[], subSize: 0 };
  outer: for (let ts = REPORT_SIZES.title; ts >= COVER.minTitle; ts -= 2) {
    for (let ss = REPORT_SIZES.subtitle; ss >= COVER.minSubtitle; ss -= 2) {
      const titleLines = wrapPlain(title, fonts.bold, ts, maxWidth);
      const subLines = subtitle ? wrapPlain(subtitle, fonts.medium, ss, maxWidth) : [];
      fit = { titleLines, titleSize: ts, subLines, subSize: ss };
      if (measure(titleLines, ts, subLines, ss) <= room) break outer;
    }
  }
  // Still too long at the smallest sizes: cut the subtitle short first, then the title.
  while (measure(fit.titleLines, fit.titleSize, fit.subLines, fit.subSize) > room) {
    if (fit.subLines.length > 1) {
      fit.subLines = clampLines(fit.subLines, fit.subLines.length - 1, fonts.medium, fit.subSize, maxWidth);
    } else if (fit.titleLines.length > 1) {
      fit.titleLines = clampLines(fit.titleLines, fit.titleLines.length - 1, fonts.bold, fit.titleSize, maxWidth);
    } else if (fit.subLines.length === 1) {
      fit.subLines = [];
    } else break;
  }

  const height = measure(fit.titleLines, fit.titleSize, fit.subLines, fit.subSize);
  let y = COVER.top + Math.max(0, (room - height) / 2);
  for (const line of fit.titleLines) {
    const lead = fit.titleSize * LEAD.heading;
    const w = fonts.bold.widthOfTextAtSize(line, fit.titleSize);
    page.drawText(line, {
      x: (W - w) / 2,
      y: H - (y + baselineOffset(fonts.bold, fit.titleSize, lead)),
      size: fit.titleSize,
      font: fonts.bold,
      color: GOLD,
    });
    y += lead;
  }
  if (fit.subLines.length) y += 10;
  for (const line of fit.subLines) {
    const lead = fit.subSize * LEAD.sub;
    const w = fonts.medium.widthOfTextAtSize(line, fit.subSize);
    page.drawText(line, {
      x: (W - w) / 2,
      y: H - (y + baselineOffset(fonts.medium, fit.subSize, lead)),
      size: fit.subSize,
      font: fonts.medium,
      color: INK,
    });
    y += lead;
  }
}

type SdgLayout = { top: number; perRow: number[]; size: number; gap: number; rowGap: number };

/**
 * Where the SDG icons go: up to eight in one row in the template's band (80
 * pt icons for up to six, a little smaller for seven or eight); more in two
 * rows, in a band grown upward so both rows have the same room above and below.
 */
function sdgLayout(n: number, W: number): SdgLayout {
  const usable = W - 2 * COVER.sideMargin;
  if (n <= 8) {
    const gap = n <= 3 ? 36 : n <= 6 ? 14 : 12;
    const size = n > 0 ? Math.min(80, (usable - (n - 1) * gap) / n) : 0;
    return { top: COVER.band.top, perRow: [n], size, gap, rowGap: 0 };
  }
  const first = Math.ceil(n / 2);
  const gap = 10;
  const rowGap = 10;
  const size = Math.min(48, (usable - (first - 1) * gap) / first);
  const top = Math.min(COVER.band.top, COVER.band.bottom - (2 * size + rowGap + 2 * COVER.band.margin));
  return { top, perRow: [first, n - first], size, gap, rowGap };
}

/** The SDG icons, centred in the cover's maroon band. */
function drawSdgBand(page: PDFPage, icons: PDFImage[], W: number, H: number, band: SdgLayout) {
  if (icons.length === 0) return;
  const { size, gap, rowGap } = band;
  const rows = band.perRow.map((count, i) => icons.slice(i === 0 ? 0 : band.perRow[0], i === 0 ? count : undefined));
  const middle = (band.top + COVER.band.bottom) / 2;
  let top = middle - (rows.length * size + (rows.length - 1) * rowGap) / 2;
  for (const row of rows) {
    const total = row.length * size + (row.length - 1) * gap;
    let x = (W - total) / 2;
    for (const icon of row) {
      page.drawImage(icon, { x, y: H - top - size, width: size, height: size });
      x += size + gap;
    }
    top += size + rowGap;
  }
}

// ------------------------------------------------------------ content flow

/** A block laid out into lines, ready to place on pages. */
type Laid = {
  lines: number;
  lead: number;
  before: number;
  after: number;
  /** Headings: keep with the start of what follows. */
  keepWithNext: boolean;
  /** Start on a new page. */
  breakBefore?: boolean;
  /** Told the page number (1 is the cover) where the block starts. */
  onPlace?: (page: number) => void;
  /** Draws line `i` with the top of its line box at `top` (points from the page top). */
  draw: (page: PDFPage, i: number, top: number) => void;
};

type Flow = {
  page: PDFPage;
  /** The page's number in the PDF; the cover is 1. */
  number: number;
  y: number;
  top: number;
  bottom: number;
  newPage: () => void;
  atTop: () => boolean;
};

/** Pages are added as the text needs them, so a report with nothing to say has only its cover. */
function startFlow(doc: PDFDocument, background: (page: PDFPage) => void, W: number, H: number): Flow {
  const flow: Flow = {
    page: null as unknown as PDFPage,
    number: 0,
    y: CONTENT.top,
    top: CONTENT.top,
    bottom: H - CONTENT.bottomMargin,
    newPage() {
      flow.page = doc.addPage([W, H]);
      flow.number = doc.getPageCount();
      background(flow.page);
      flow.y = flow.top;
    },
    atTop: () => flow.y === flow.top,
  };
  return flow;
}

function flowBlocks(flow: Flow, blocks: Laid[]) {
  if (blocks.length === 0) return;
  flow.newPage();
  blocks.forEach((block, b) => {
    if (block.breakBefore && !flow.atTop()) flow.newPage();
    if (block.keepWithNext && !flow.atTop()) {
      // The heading, any headings right after it, and the start of the text they introduce:
      // all of a short block (up to three lines, which can't be split), else its first two lines.
      let need = block.before + block.lines * block.lead + block.after;
      for (let k = b + 1; k < blocks.length; k++) {
        const next = blocks[k];
        if (next.keepWithNext) {
          need += next.before + next.lines * next.lead + next.after;
          continue;
        }
        need += next.before + (next.lines <= 3 ? next.lines : 2) * next.lead;
        break;
      }
      if (flow.y + need > flow.bottom) flow.newPage();
    }
    placeLines(flow, block);
  });
}

/** Puts a block's lines on the page, moving on to new pages as needed. No single first or last line is left alone. */
function placeLines(flow: Flow, block: Laid) {
  if (!flow.atTop()) flow.y += block.before;
  if (block.lines === 0) block.onPlace?.(flow.number);
  let i = 0;
  while (i < block.lines) {
    let fit = Math.floor((flow.bottom - flow.y + 0.01) / block.lead);
    const remaining = block.lines - i;
    if (fit <= 0) {
      flow.newPage();
      continue;
    }
    if (fit < remaining) {
      // Don't carry a single last line over to the next page…
      if (remaining - fit === 1 && fit > 1) fit -= 1;
      // …or leave a single first line at the bottom of this one.
      if (i === 0 && fit < 2 && !flow.atTop()) {
        flow.newPage();
        continue;
      }
    } else {
      fit = remaining;
    }
    if (i === 0) block.onPlace?.(flow.number);
    for (let k = 0; k < fit; k++) {
      block.draw(flow.page, i + k, flow.y);
      flow.y += block.lead;
    }
    i += fit;
    if (i < block.lines) flow.newPage();
  }
  flow.y += block.after;
}

function heading(title: string, fonts: Fonts, width: number): Laid {
  const size = REPORT_SIZES.heading;
  const lead = size * LEAD.heading;
  const font = fonts.semibold;
  // The " :" stays with the last word.
  const words = title.toUpperCase().split(" ").filter(Boolean);
  words.push(`${words.pop() ?? ""} :`);
  const lines = wrapWords(words, font, size, width);
  return {
    lines: lines.length,
    lead,
    before: 24,
    after: 10,
    keepWithNext: true,
    draw(page, i, top) {
      const baseline = page.getHeight() - (top + baselineOffset(font, size, lead));
      page.drawText(lines[i], { x: CONTENT.left, y: baseline, size, font, color: INK });
      underline(page, CONTENT.left, baseline, font.widthOfTextAtSize(lines[i], size), INK);
    },
  };
}

/**
 * Space before a section without a title, so it doesn't run on from the one
 * above. Kept with what follows, like a heading, so it moves to the next page
 * with the section's first lines.
 */
function gap(points: number): Laid {
  return { lines: 0, lead: 0, before: points, after: 0, keepWithNext: true, draw: () => {} };
}

function subheading(text: string, fonts: Fonts, width: number): Laid {
  const size = REPORT_SIZES.subheading;
  const lead = size * LEAD.sub;
  const font = fonts.semibold;
  const lines = wrapPlain(text, font, size, width);
  return {
    lines: lines.length,
    lead,
    before: 8,
    after: 4,
    keepWithNext: true,
    draw(page, i, top) {
      const baseline = page.getHeight() - (top + baselineOffset(font, size, lead));
      page.drawText(lines[i], { x: CONTENT.left, y: baseline, size, font, color: INK });
    },
  };
}

/** How far a section's numbered items are indented: room for its widest number, and never less than a bullet. */
function listIndent(body: Block[], font: PDFFont): number {
  let widest = 0;
  for (const b of body) {
    if (b.kind === "bullet" && b.marker) widest = Math.max(widest, font.widthOfTextAtSize(b.marker, REPORT_SIZES.body));
  }
  return Math.max(BULLET_INDENT, Math.ceil(widest + 10));
}

function textBlock(
  runs: Run[],
  o: {
    fonts: Fonts;
    keep: Keep;
    width: number;
    justify: boolean;
    before: number;
    after: number;
    /** A list item: its "•" or number, and how far its text is indented. */
    list?: { marker: string; indent: number };
  },
): Laid {
  const size = REPORT_SIZES.body;
  const lead = size * LEAD.body;
  const indent = o.list?.indent ?? 0;
  const maxWidth = o.width - indent;
  const space = o.fonts.regular.widthOfTextAtSize(" ", size);
  const lines = breakLines(toWords(runs, o.fonts, o.keep, size), maxWidth, space, size);
  return {
    lines: lines.length,
    lead,
    before: o.before,
    after: o.after,
    keepWithNext: false,
    draw(page, i, top) {
      const baseline = page.getHeight() - (top + baselineOffset(o.fonts.regular, size, lead));
      if (o.list && i === 0) {
        if (o.list.marker === "•") {
          page.drawText("•", { x: CONTENT.left + 5, y: baseline, size, font: o.fonts.bold, color: INK });
        } else {
          // Numbers line up on their right edge, 6 pt before the text.
          const w = o.fonts.regular.widthOfTextAtSize(o.list.marker, size);
          page.drawText(o.list.marker, { x: CONTENT.left + indent - 6 - w, y: baseline, size, font: o.fonts.regular, color: INK });
        }
      }
      drawLine(page, lines[i], CONTENT.left + indent, baseline, maxWidth, space, size, o.justify);
    },
  };
}

// ------------------------------------------------------------ text

/**
 * Letters Poppins has that pdf-lib can't set: Devanagari needs shaping (and
 * makes fontkit throw), and joiners and variation selectors would leave gaps.
 */
const UNSET = /[\u0900-\u097f\u1cd0-\u1cff\ua8e0-\ua8ff\u200b-\u200f\u2060\ufe00-\ufe0f\ufeff]/u;
/** Arrows, which Poppins lacks, print as a dash: "Registration → Inauguration". */
const ARROW = /[\u2190-\u21ff\u27f5-\u27ff\u2794-\u27bf\u2b05-\u2b0d]/u;
/** Marks a dropped character while the text is cleaned up. */
const DROPPED = "\u0000";

/**
 * Drops characters Poppins can't draw (emoji, other scripts), so they don't
 * print as boxes, without leaving stray spaces where they were.
 */
function characterFilter(font: PDFFont): Keep {
  const known = new Set(font.getCharacterSet());
  const dash = known.has(0x2013) ? "–" : "-";
  return (s) => {
    let out = "";
    for (const raw of s.normalize("NFC")) {
      const ch = ARROW.test(raw) ? dash : raw;
      if (/\s/.test(ch)) out += " ";
      else if (known.has(ch.codePointAt(0)!) && !UNSET.test(ch)) out += ch;
      else out += DROPPED;
    }
    return (
      out
        // "a cause 🌍." → "a cause.": a dropped character before punctuation or the end takes its space along.
        .replace(/ *\0[\0 ]*(?=[.,;:!?)\]}…]|$)/g, "")
        // Elsewhere it leaves one space if there was one around it, else nothing.
        .replace(/[\0 ]*\0[\0 ]*/g, (m) => (m.includes(" ") ? " " : ""))
        .replace(/ {2,}/g, " ")
    );
  };
}

function fontFor(fonts: Fonts, bold: boolean, italic: boolean): PDFFont {
  if (bold && italic) return fonts.boldItalic;
  if (bold) return fonts.semibold;
  if (italic) return fonts.italic;
  return fonts.regular;
}

/** Words made of pieces, so "**Bold:** plain" keeps "Bold:" in one font and the rest in another. */
function toWords(runs: Run[], fonts: Fonts, keep: Keep, size: number): Word[] {
  const words: Word[] = [];
  let pieces: Piece[] = [];
  const end = () => {
    if (pieces.length) words.push({ pieces, width: pieces.reduce((w, p) => w + p.width, 0) });
    pieces = [];
  };
  for (const run of runs) {
    const font = fontFor(fonts, run.bold, run.italic);
    for (const part of keep(run.text).split(/( +)/)) {
      if (!part) continue;
      if (/^ +$/.test(part)) {
        end();
        continue;
      }
      pieces.push({ text: part, font, width: font.widthOfTextAtSize(part, size) });
    }
  }
  end();
  return words;
}

/** Greedy line breaking. A word longer than a line is split between letters. */
function breakLines(words: Word[], maxWidth: number, space: number, size: number): Line[] {
  const lines: Line[] = [];
  let current: Word[] = [];
  let width = 0;
  for (const word of words.flatMap((w) => splitLong(w, maxWidth, size))) {
    const added = current.length ? space + word.width : word.width;
    if (current.length && width + added > maxWidth) {
      lines.push({ words: current, width, last: false });
      current = [word];
      width = word.width;
    } else {
      current.push(word);
      width += added;
    }
  }
  if (current.length) lines.push({ words: current, width, last: true });
  return lines;
}

function splitLong(word: Word, maxWidth: number, size: number): Word[] {
  if (word.width <= maxWidth) return [word];
  const out: Word[] = [];
  let pieces: Piece[] = [];
  let width = 0;
  for (const p of word.pieces) {
    for (const ch of p.text) {
      const w = p.font.widthOfTextAtSize(ch, size);
      if (width + w > maxWidth && pieces.length) {
        out.push({ pieces, width });
        pieces = [];
        width = 0;
      }
      const last = pieces.at(-1);
      if (last && last.font === p.font) {
        last.text += ch;
        last.width += w;
      } else pieces.push({ text: ch, font: p.font, width: w });
      width += w;
    }
  }
  if (pieces.length) out.push({ pieces, width });
  return out;
}

/**
 * Justified lines stretch their spaces, but never to more than four spaces'
 * width; the last line stays ragged. Each word but the last is drawn with its
 * space, so text copied out of the PDF keeps its spaces.
 */
function drawLine(
  page: PDFPage,
  line: Line,
  x: number,
  baseline: number,
  maxWidth: number,
  space: number,
  size: number,
  justify: boolean,
) {
  const gaps = line.words.length - 1;
  let extra = justify && !line.last && gaps > 0 ? (maxWidth - line.width) / gaps : 0;
  if (extra > space * 3) extra = 0;
  let cx = x;
  line.words.forEach((word, w) => {
    word.pieces.forEach((p, k) => {
      const spaced = k === word.pieces.length - 1 && w < gaps;
      page.drawText(spaced ? `${p.text} ` : p.text, { x: cx, y: baseline, size, font: p.font, color: INK });
      cx += p.width;
    });
    cx += space + extra;
  });
}

/** Wraps plain text in one font at its spaces. */
function wrapPlain(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  return wrapWords(text.split(" ").filter(Boolean), font, size, maxWidth);
}

/** Puts words on lines; a word wider than a line is split between letters. */
function wrapWords(words: string[], font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const whole of words) {
    for (const w of splitPlain(whole, font, size, maxWidth)) {
      const next = current ? `${current} ${w}` : w;
      if (current && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(current);
        current = w;
      } else current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function splitPlain(word: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
  const out: string[] = [];
  let current = "";
  for (const ch of word) {
    if (current && font.widthOfTextAtSize(current + ch, size) > maxWidth) {
      out.push(current);
      current = ch;
    } else current += ch;
  }
  if (current) out.push(current);
  return out;
}

/** The first `most` lines; if that cuts the text short, the last one ends in "…". */
function clampLines(lines: string[], most: number, font: PDFFont, size: number, maxWidth: number): string[] {
  if (lines.length <= most) return lines;
  if (most <= 0) return [];
  const kept = lines.slice(0, most);
  const ellipsis = font.getCharacterSet().includes(0x2026) ? "…" : "...";
  let last = kept[most - 1];
  while (last && font.widthOfTextAtSize(`${last}${ellipsis}`, size) > maxWidth) last = [...last].slice(0, -1).join("");
  kept[most - 1] = `${last.replace(/[\s,;:.–-]+$/, "")}${ellipsis}`;
  return kept;
}

/** From the top of a line box to its baseline, with the text centred in the box. */
function baselineOffset(font: PDFFont, size: number, lead: number): number {
  const ascent = font.heightAtSize(size, { descender: false });
  const full = font.heightAtSize(size);
  return (lead - full) / 2 + ascent;
}

function underline(page: PDFPage, x: number, baseline: number, width: number, color: Color) {
  page.drawLine({ start: { x, y: baseline - 3.2 }, end: { x: x + width, y: baseline - 3.2 }, thickness: 1.1, color });
}
