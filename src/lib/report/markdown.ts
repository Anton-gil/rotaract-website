/**
 * The small piece of Markdown a report section is written in, and what the
 * AI reply uses too: paragraphs, "- " bullets, "1. " numbered items, "### "
 * subheadings, **bold** and *italic*. Anything else is kept as plain text.
 *
 * Pure: no imports, so the PDF builder can use it in the browser and in Node.
 */

export type Run = { text: string; bold: boolean; italic: boolean };

export type Block =
  | { kind: "para"; runs: Run[] }
  /** A list item. `marker` is "1." or "1)" for a numbered item; bullets have none. */
  | { kind: "bullet"; runs: Run[]; marker?: string }
  | { kind: "sub"; text: string };

const BULLET = /^\s*[-*•●○◦▪■‣]\s+/;
/** "1. " or "1) ". Letters ("a) ") are left out: a paragraph can start with an initial, as in "A. P. J. Abdul Kalam". */
const NUMBERED = /^\s*(\d{1,3})([.)])\s+/;
const SUB = /^\s*#{1,6}\s+/;
/** "---", "***", "___" or "- - -": a rule between parts, which a report doesn't draw. */
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
/** A bullet with nothing after it. */
const EMPTY_ITEM = /^\s*([-*•●○◦▪■‣]|\d{1,3}[.)])\s*$/;

/** Splits a section's text into paragraphs, list items and subheadings. */
export function parseBody(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let kind: "para" | "bullet" | null = null;
  let marker: string | undefined;

  const flush = () => {
    if (kind && lines.length > 0) {
      const runs = parseInline(lines.join(" "));
      if (runs.length > 0) blocks.push(kind === "bullet" ? { kind, runs, ...(marker ? { marker } : {}) } : { kind, runs });
    }
    lines = [];
    kind = null;
    marker = undefined;
  };

  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/\t/g, " ");
    const numbered = NUMBERED.exec(line);
    if (line.trim() === "" || RULE.test(line) || EMPTY_ITEM.test(line)) {
      flush();
    } else if (SUB.test(line)) {
      flush();
      const text = plainText(line.replace(SUB, "").replace(/\s+#+\s*$/, ""));
      if (text) blocks.push({ kind: "sub", text });
    } else if (BULLET.test(line)) {
      flush();
      kind = "bullet";
      lines.push(line.replace(BULLET, "").trim());
    } else if (numbered) {
      flush();
      kind = "bullet";
      marker = `${numbered[1]}${numbered[2]}`;
      lines.push(line.slice(numbered[0].length).trim());
    } else if (kind === "bullet" && /^\s/.test(line)) {
      // An indented line carries on the item above it.
      lines.push(line.trim());
    } else {
      if (kind === "bullet") flush();
      kind = "para";
      lines.push(line.trim());
    }
  }
  flush();
  return blocks;
}

/** The text without its Markdown markers, for headings. */
export function plainText(text: string): string {
  return parseInline(text)
    .map((r) => r.text)
    .join("");
}

type Delimiter = {
  count: number;
  readonly length: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  /** Left out of matching: it sat inside a pair that closed. */
  dead: boolean;
  /** What this run opens, outermost first, and what it closes, innermost first. */
  opens: ("b" | "i")[];
  closes: ("b" | "i")[];
};

/**
 * Bold and italic inside a line, by CommonMark's rules for "*": a run of
 * stars opens only before a word and closes only after one, so "5 * 3" and a
 * stray "money*" stay as typed. `***x***` is both; `\*` is a literal star.
 */
export function parseInline(text: string): Run[] {
  // Tokens: plain text, or a run of stars (as its index in `delims`).
  const tokens: (string | number)[] = [];
  const delims: Delimiter[] = [];
  const chars = [...text];
  let plain = "";
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch === "\\" && (chars[i + 1] === "*" || chars[i + 1] === "\\")) {
      plain += chars[i + 1];
      i += 2;
      continue;
    }
    if (ch !== "*") {
      plain += ch;
      i++;
      continue;
    }
    let j = i;
    while (chars[j] === "*") j++;
    const before = i > 0 ? chars[i - 1] : " ";
    const after = j < chars.length ? chars[j] : " ";
    const leftFlanking = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before));
    const rightFlanking = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after));
    if (plain) tokens.push(plain);
    plain = "";
    tokens.push(delims.length);
    delims.push({
      count: j - i,
      length: j - i,
      canOpen: leftFlanking,
      canClose: rightFlanking,
      dead: false,
      opens: [],
      closes: [],
    });
    i = j;
  }
  if (plain) tokens.push(plain);

  // Pair each closer with the nearest opener before it.
  for (let c = 0; c < delims.length; c++) {
    const closer = delims[c];
    if (!closer.canClose || closer.dead) continue;
    while (closer.count > 0) {
      let o = c - 1;
      for (; o >= 0; o--) {
        const opener = delims[o];
        if (opener.dead || opener.count === 0 || !opener.canOpen) continue;
        // CommonMark's "rule of three", so "*a **b***" pairs the way it reads.
        const either = opener.canClose || closer.canOpen;
        if (either && (opener.length + closer.length) % 3 === 0 && !(opener.length % 3 === 0 && closer.length % 3 === 0)) {
          continue;
        }
        break;
      }
      if (o < 0) break;
      const opener = delims[o];
      const use = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
      const tag = use === 2 ? "b" : "i";
      opener.count -= use;
      closer.count -= use;
      opener.opens.unshift(tag);
      closer.closes.push(tag);
      for (let k = o + 1; k < c; k++) delims[k].dead = true;
    }
  }

  const runs: Run[] = [];
  let bold = 0;
  let italic = 0;
  const push = (t: string) => {
    if (!t) return;
    const b = bold > 0;
    const it = italic > 0;
    const last = runs.at(-1);
    if (last && last.bold === b && last.italic === it) last.text += t;
    else runs.push({ text: t, bold: b, italic: it });
  };
  const step = (tag: "b" | "i", by: number) => {
    if (tag === "b") bold += by;
    else italic += by;
  };
  for (const t of tokens) {
    if (typeof t === "string") {
      push(t);
      continue;
    }
    // A closer's stars come off its start and an opener's off its end; any left over print as typed.
    const d = delims[t];
    for (const tag of d.closes) step(tag, -1);
    push("*".repeat(d.count));
    for (const tag of d.opens) step(tag, 1);
  }
  return collapseSpaces(runs);
}

const isSpace = (ch: string) => /\s/u.test(ch);
const isPunct = (ch: string) => /[\p{P}\p{S}]/u.test(ch);

/** One space between words, none at the ends. */
function collapseSpaces(runs: Run[]): Run[] {
  const out: Run[] = [];
  let lastSpace = true;
  for (const r of runs) {
    let t = "";
    for (const ch of r.text) {
      const space = /\s/.test(ch);
      if (space && lastSpace) continue;
      t += space ? " " : ch;
      lastSpace = space;
    }
    if (t) out.push({ ...r, text: t });
  }
  const last = out.at(-1);
  if (last) {
    last.text = last.text.replace(/ $/, "");
    if (!last.text) out.pop();
  }
  return out;
}
