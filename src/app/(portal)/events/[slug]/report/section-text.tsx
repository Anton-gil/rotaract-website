"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { EditorContent, Extension, useEditor, useEditorState, type ChainedCommands } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading3, Italic, List, ListOrdered } from "lucide-react";
import type { Block } from "@/lib/report/markdown";
import { blocksToDoc, docToBlocks, type RichNode } from "@/lib/report/rich";

/**
 * Only what the report can print: paragraphs, bold, italic, bullet and
 * numbered lists, and one size of subheading. Pasted text keeps its words,
 * lists and bold or italic; fonts, colours, sizes, links and pictures fall
 * away, because the editor has nowhere to put them.
 */
/** A gap the AI left: "[TO FILL]", "[TO FILL: number of guests]", "[to-fill]". */
const GAP = /\[\s*to[\s-]*fill\b[^\]\n]*\]/gi;

/** Marks each gap in flame, so it stands out until it's filled. Only colours the text; changes nothing. */
const GapHighlight = Extension.create({
  name: "gapHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations(state) {
            const marks: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!node.isText || !node.text) return;
              for (const m of node.text.matchAll(GAP)) {
                const from = pos + (m.index ?? 0);
                marks.push(Decoration.inline(from, from + m[0].length, { class: "rounded bg-flame-600/25 px-0.5 text-flame-400" }));
              }
            });
            return DecorationSet.create(state.doc, marks);
          },
        },
      }),
    ];
  },
});

const EXTENSIONS = [
  GapHighlight,
  StarterKit.configure({
    heading: { levels: [3] },
    blockquote: false,
    codeBlock: false,
    code: false,
    horizontalRule: false,
    strike: false,
    underline: false,
    link: false,
  }),
];

/**
 * Pasted HTML, before the editor reads it: any heading becomes a subheading
 * (the one size the report has), and each table row a line of its own with
 * its cells apart, rather than one run of words.
 */
function tidyPastedHtml(html: string): string {
  return html
    .replace(/<h[1-6](\s[^>]*)?>/gi, "<h3>")
    .replace(/<\/h[1-6]>/gi, "</h3>")
    .replace(/<\/?(table|thead|tbody|tfoot|colgroup|col|caption)\b[^>]*>/gi, "")
    .replace(/<tr\b[^>]*>/gi, "<p>")
    .replace(/<\/tr>/gi, "</p>")
    .replace(/<t[dh]\b[^>]*>/gi, "<span>")
    .replace(/<\/t[dh]>/gi, " </span>");
}

/** The text of one report section. `initial` is read once; remount (change the key) to load other text. */
export function SectionText({
  initial,
  label,
  hint,
  onChange,
  onFocus,
}: {
  initial: Block[];
  /** Names the box for screen readers, e.g. "Introduction". */
  label: string;
  /** Shown while the box is empty. */
  hint: string;
  onChange: (blocks: Block[]) => void;
  onFocus?: () => void;
}) {
  const handlers = useRef({ onChange, onFocus });
  useEffect(() => {
    handlers.current = { onChange, onFocus };
  });

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: blocksToDoc(initial),
    // Rendered on the server too; the editor itself starts in the browser.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "aria-label": label,
        "aria-multiline": "true",
        role: "textbox",
        class: "min-h-32 px-4 py-3 text-[15px] leading-relaxed text-fg outline-none",
      },
      transformPastedHTML: tidyPastedHtml,
    },
    onUpdate: ({ editor }) => handlers.current.onChange(docToBlocks(editor.getJSON() as RichNode)),
    onFocus: () => handlers.current.onFocus?.(),
  });

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            bullets: e.isActive("bulletList"),
            numbers: e.isActive("orderedList"),
            sub: e.isActive("heading", { level: 3 }),
            empty: e.isEmpty,
          }
        : null,
  });

  const run = (command: (chain: ChainedCommands) => ChainedCommands) => {
    if (editor) command(editor.chain().focus()).run();
  };

  return (
    <div className="rounded-2xl border border-edge bg-surface-2/40 transition-colors focus-within:border-gold-400">
      <div role="toolbar" aria-label={`Formatting for ${label}`} className="flex flex-wrap gap-1 border-b border-edge px-2 py-1.5">
        <Tool label="Bold" active={state?.bold} onPress={() => run((c) => c.toggleBold())}>
          <Bold aria-hidden className="size-4" strokeWidth={2.4} />
        </Tool>
        <Tool label="Italic" active={state?.italic} onPress={() => run((c) => c.toggleItalic())}>
          <Italic aria-hidden className="size-4" strokeWidth={2.2} />
        </Tool>
        <span aria-hidden className="mx-1 my-2 w-px bg-edge" />
        <Tool label="Bullet list" active={state?.bullets} onPress={() => run((c) => c.toggleBulletList())}>
          <List aria-hidden className="size-4" strokeWidth={2.2} />
        </Tool>
        <Tool label="Numbered list" active={state?.numbers} onPress={() => run((c) => c.toggleOrderedList())}>
          <ListOrdered aria-hidden className="size-4" strokeWidth={2.2} />
        </Tool>
        <Tool label="Subheading" active={state?.sub} onPress={() => run((c) => c.toggleHeading({ level: 3 }))}>
          <Heading3 aria-hidden className="size-4" strokeWidth={2.2} />
        </Tool>
      </div>
      <div className="relative">
        {(state?.empty ?? initial.length === 0) && (
          <p aria-hidden className="pointer-events-none absolute inset-x-4 top-3 text-[15px] leading-relaxed text-fg-faint">
            {hint}
          </p>
        )}
        <EditorContent
          editor={editor}
          className="[&_.ProseMirror>*+*]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_li]:my-1 [&_li]:pl-1 [&_li]:marker:text-gold-300 [&_ol]:list-decimal [&_ol]:pl-6 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5"
        />
        {!editor && (
          // Before the editor starts: the text as it will be, so the page doesn't jump.
          <div aria-hidden className="min-h-32 px-4 py-3 text-[15px] leading-relaxed text-fg-muted">
            {initial.map((b, i) => (
              <p key={i} className={i > 0 ? "mt-3" : ""}>
                {b.kind === "sub" ? b.text : `${b.kind === "bullet" ? `${b.marker ?? "•"} ` : ""}${b.runs.map((r) => r.text).join("")}`}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Tool({ label, active = false, onPress, children }: { label: string; active?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      // Keep the text's selection: act without taking focus from the editor.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className={`grid size-9 place-items-center rounded-full transition-colors ${
        active ? "bg-gold-400 text-on-gold" : "text-fg-muted hover:bg-surface-3 hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}
