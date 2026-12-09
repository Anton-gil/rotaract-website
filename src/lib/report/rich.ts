/**
 * The editor's document (TipTap's JSON) to report blocks and back. The editor
 * allows paragraphs, bold, italic, bullet and numbered lists and one size of
 * subheading; lists can nest there but not in the report, so a nested item
 * comes out as an item of its own. Pure, with no TipTap import, so it runs
 * and can be tested anywhere.
 */
import type { Block, Run } from "./markdown.ts";

export type RichMark = { type: string; attrs?: Record<string, unknown> };
export type RichNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
};

// ------------------------------------------------------------ editor → blocks

export function docToBlocks(doc: RichNode): Block[] {
  const out: Block[] = [];

  /** `nested`: inside a list item, where any list prints as plain bullets. */
  const walk = (nodes: readonly RichNode[] | undefined, nested = false) => {
    for (const node of nodes ?? []) {
      if (node.type === "paragraph") {
        const runs = inline(node.content);
        if (runs.length) out.push({ kind: "para", runs });
      } else if (node.type === "heading") {
        const text = inline(node.content)
          .map((r) => r.text)
          .join("");
        if (text) out.push({ kind: "sub", text });
      } else if (node.type === "bulletList" || node.type === "orderedList") {
        list(node, nested);
      } else if (node.content) {
        // Anything else that holds text (a quote, say): its paragraphs count as paragraphs.
        walk(node.content, nested);
      }
    }
  };

  /**
   * A list's items. The report has no indents, so a list inside a list comes
   * out as bullets between its parent's items: numbering it would clash with
   * the numbers around it.
   */
  const list = (node: RichNode, nested: boolean) => {
    const ordered = node.type === "orderedList" && !nested;
    let n = ordered ? startOf(node) : 0;
    for (const item of node.content ?? []) {
      if (item.type !== "listItem") continue;
      // The item's own text: its paragraphs, joined into one.
      const runs: Run[] = [];
      const inner: RichNode[] = [];
      for (const child of item.content ?? []) {
        if (child.type === "paragraph" || child.type === "heading") {
          const r = inline(child.content);
          if (r.length && runs.length) runs.push({ text: " ", bold: false, italic: false });
          runs.push(...r);
        } else inner.push(child);
      }
      const merged = tidy(runs);
      if (merged.length) {
        out.push(ordered ? { kind: "bullet", runs: merged, marker: `${n}.` } : { kind: "bullet", runs: merged });
        if (ordered) n++;
      }
      walk(inner, true);
    }
  };

  walk(doc.content);
  return out;
}

function startOf(node: RichNode): number {
  const start = node.attrs?.start;
  // Four digits at most, as the saved draft allows (MARKER in draft.ts).
  return typeof start === "number" && Number.isInteger(start) && start >= 0 && start <= 9000 ? start : 1;
}

/** A paragraph's text as runs: marks kept, line breaks as spaces, single spaces, no spaces at the ends. */
function inline(content: readonly RichNode[] | undefined): Run[] {
  const runs: Run[] = [];
  for (const node of content ?? []) {
    if (node.type === "text" && typeof node.text === "string") {
      const marks = new Set((node.marks ?? []).map((m) => m.type));
      runs.push({ text: node.text, bold: marks.has("bold"), italic: marks.has("italic") });
    } else if (node.type === "hardBreak") {
      runs.push({ text: " ", bold: false, italic: false });
    }
  }
  return tidy(runs);
}

/**
 * Characters that print as nothing: zero-width spaces and joiners (common in
 * pasted text), direction marks and C1 controls. Text of only these is empty.
 */
const INVISIBLE = /[\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

/** Merges runs of the same style, makes all white space single spaces, and trims the ends. */
function tidy(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  let lastSpace = true;
  for (const r of runs) {
    let text = "";
    for (const ch of r.text.replace(INVISIBLE, "").replace(/[\u0000-\u001f\u007f]/g, " ")) {
      const space = /\s/.test(ch);
      if (space && lastSpace) continue;
      text += space ? " " : ch;
      lastSpace = space;
    }
    if (!text) continue;
    const last = out.at(-1);
    if (last && last.bold === r.bold && last.italic === r.italic) last.text += text;
    else out.push({ text, bold: r.bold, italic: r.italic });
  }
  const last = out.at(-1);
  if (last) {
    last.text = last.text.replace(/ $/, "");
    if (!last.text) out.pop();
  }
  return out;
}

// ------------------------------------------------------------ blocks → editor

export function blocksToDoc(blocks: readonly Block[]): RichNode {
  const content: RichNode[] = [];
  let list: RichNode | null = null;
  let last = 0;
  for (const b of blocks) {
    if (b.kind === "bullet") {
      const number = b.marker ? Number.parseInt(b.marker, 10) : 0;
      const type = b.marker ? "orderedList" : "bulletList";
      // A new list when the kind changes or the numbers don't follow on (start again, or skip), so they stay as written.
      if (!list || list.type !== type || (b.marker && number !== last + 1)) {
        list = { type, ...(b.marker ? { attrs: { start: number } } : {}), content: [] };
        content.push(list);
      }
      list.content!.push({ type: "listItem", content: [paragraph(b.runs)] });
      last = number;
      continue;
    }
    list = null;
    last = 0;
    if (b.kind === "para") content.push(paragraph(b.runs));
    else if (b.text) content.push({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: b.text }] });
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

function paragraph(runs: readonly Run[]): RichNode {
  // The editor refuses empty text nodes.
  const content = runs
    .filter((r) => r.text)
    .map((r): RichNode => {
      const marks = [...(r.bold ? [{ type: "bold" }] : []), ...(r.italic ? [{ type: "italic" }] : [])];
      return marks.length ? { type: "text", text: r.text, marks } : { type: "text", text: r.text };
    });
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}
