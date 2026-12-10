"use client";

import { useId, useState } from "react";
import { SDGS } from "@/config/club";
import { BUTTON_BASE, BUTTON_STYLES, Card, DocMark } from "@/components/ui";
import { REPORT_LIMITS, titleKey } from "@/lib/report/draft";
import { buildPrompt, countGaps, readReply, type PromptFacts, type ReplyRead } from "@/lib/report/reply";
import { LABEL } from "../../../account/form-bits";

const TEXTAREA =
  "w-full min-w-0 rounded-2xl border border-edge bg-surface-2 px-4 py-3 text-sm leading-relaxed text-fg placeholder:text-fg-faint focus:border-gold-400";

/** What a reply would change, section by section, before anything is changed. */
type Plan = {
  reply: ReplyRead;
  replaces: string[];
  fills: string[];
  adds: string[];
  /** Sections there's no room for (a report has at most 20). */
  leftOut: string[];
  gaps: number;
};

/**
 * "Write it with AI": rough notes, a prompt to copy into your own AI, and a
 * box for its reply. The reply is read here, with no AI on the portal's side;
 * what it would change is shown before anything changes. It never touches the
 * event's details or "Prepared by".
 */
export function AiCard({
  notes,
  onNotes,
  facts,
  current,
  onApply,
}: {
  notes: string;
  onNotes: (notes: string) => void;
  /** The event and the report as they stand, for the prompt. */
  facts: Omit<PromptFacts, "notes" | "goals">;
  /** The report's sections now, and whether each has text. */
  current: { title: string; written: boolean }[];
  onApply: (reply: ReplyRead) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(() => !current.some((s) => s.written));
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [reply, setReply] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [unread, setUnread] = useState<string[] | null>(null);
  const [applied, setApplied] = useState<string | null>(null);

  const prompt = () => buildPrompt({ ...facts, notes, goals: SDGS.map((g) => ({ n: g.n, name: g.name })) });

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt());
      setCopied("yes");
    } catch {
      // No clipboard (an old browser, or the page isn't allowed): show the prompt to copy by hand.
      setCopied("failed");
    }
  }

  function read() {
    setApplied(null);
    const result = readReply(reply, facts.sections);
    if (result.sections.length === 0 && !result.title && !result.subtitle && !result.sdgs) {
      setPlan(null);
      setUnread(result.problems.length > 0 ? result.problems : ["The portal couldn't find a report in that reply."]);
      return;
    }
    setUnread(null);
    const next: Plan = { reply: result, replaces: [], fills: [], adds: [], leftOut: [], gaps: 0 };
    let count = current.length;
    for (const s of result.sections) {
      const match = current.find((c) => titleKey(c.title) === titleKey(s.title));
      if (match) (match.written ? next.replaces : next.fills).push(match.title.trim() || s.title);
      else if (count < REPORT_LIMITS.sections) {
        next.adds.push(s.title);
        count++;
      } else next.leftOut.push(s.title);
      next.gaps += countGaps(
        s.blocks.map((b) => (b.kind === "sub" ? b.text : b.runs.map((r) => r.text).join(""))).join("\n"),
      );
    }
    setPlan(next);
  }

  function apply() {
    if (!plan) return;
    // Sections with no room are dropped before the reply goes in.
    const keep = new Set(plan.leftOut);
    onApply({ ...plan.reply, sections: plan.reply.sections.filter((s) => !keep.has(s.title)) });
    const n = plan.replaces.length + plan.fills.length + plan.adds.length;
    setApplied(
      `Filled in ${n === 1 ? "1 section" : `${n} sections`}${plan.gaps > 0 ? `; ${plan.gaps === 1 ? "1 gap" : `${plan.gaps} gaps`} marked [TO FILL] to fill` : ""}.`,
    );
    setPlan(null);
    setReply("");
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-bold uppercase leading-none text-fg">Write it with AI</h2>
          <p className="mt-1.5 text-sm text-fg-muted">
            Notes in, a prompt out for your own AI (ChatGPT, Gemini or Claude), and its reply back here.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => setOpen((o) => !o)}
          className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary} shrink-0 px-4 py-2`}
        >
          {open ? "Hide" : "Show"}
        </button>
      </div>

      {applied && (
        <p aria-live="polite" className="mt-4 flex items-start gap-2 text-sm text-fg">
          <span className="mt-0.5">
            <DocMark state="filed" size="sm" />
          </span>
          {applied}
        </p>
      )}

      <div id={`${id}-body`} hidden={!open} className="mt-5 space-y-5">
        <div>
          <label htmlFor={`${id}-notes`} className={LABEL}>
            Your notes
          </label>
          <textarea
            id={`${id}-notes`}
            value={notes}
            rows={6}
            maxLength={REPORT_LIMITS.notes}
            placeholder="What happened, in order. Guests, numbers, results, moments worth keeping. Rough notes are fine."
            onChange={(e) => onNotes(e.target.value)}
            className={TEXTAREA}
          />
          <p className="mt-1.5 px-1 text-xs text-fg-faint">
            Saved with the report, so the other chairpersons see them. The AI uses only these and the event&rsquo;s details;
            anything missing comes back as [TO FILL].
          </p>
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void copyPrompt()} className={`${BUTTON_BASE} ${BUTTON_STYLES.primary}`}>
              Copy prompt
            </button>
            <p aria-live="polite" className="text-sm text-fg-muted">
              {copied === "yes"
                ? "Copied. Paste it into your AI, then copy its whole reply (the code block's Copy button keeps the formatting)."
                : copied === "failed"
                  ? "Your browser didn't allow copying. Select the prompt below and copy it."
                  : "Copies the event's details, your notes, the sections and the SDGs, with how the AI should reply."}
            </p>
          </div>
          {copied === "failed" && (
            <textarea
              readOnly
              value={prompt()}
              rows={8}
              aria-label="The prompt"
              onFocus={(e) => e.currentTarget.select()}
              className={`${TEXTAREA} mt-3 font-mono text-xs`}
            />
          )}
        </div>

        <div>
          <label htmlFor={`${id}-reply`} className={LABEL}>
            The AI&rsquo;s reply
          </label>
          <textarea
            id={`${id}-reply`}
            value={reply}
            rows={6}
            placeholder="Paste the whole reply here."
            onChange={(e) => {
              setReply(e.target.value);
              setPlan(null);
              setUnread(null);
            }}
            className={TEXTAREA}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!reply.trim()}
              onClick={read}
              className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary} disabled:opacity-50`}
            >
              Read the reply
            </button>
          </div>
        </div>

        {unread && <Problems lines={unread} />}

        {plan && (
          <div className="rounded-2xl bg-surface-2 p-4">
            <p className="text-sm font-medium text-fg">Before anything changes, this is what the reply would do:</p>
            <dl className="mt-3 space-y-1.5 text-sm">
              <Line label="Replaces" items={plan.replaces} />
              <Line label="Fills in" items={plan.fills} />
              <Line label="Adds" items={plan.adds} />
              <Line label="No room for" items={plan.leftOut} />
              {plan.reply.title && <Line label="Title" items={[plan.reply.title]} />}
              {plan.reply.subtitle && <Line label="Subtitle" items={[plan.reply.subtitle]} />}
              {plan.reply.sdgs && <Line label="SDGs" items={[plan.reply.sdgs.join(", ") || "none"]} />}
            </dl>
            {plan.gaps > 0 && (
              <p className="mt-3 text-sm text-fg-muted">
                {plan.gaps === 1
                  ? "It left 1 gap marked [TO FILL]. It's highlighted, and the PDF can be saved once it's filled."
                  : `It left ${plan.gaps} gaps marked [TO FILL]. They're highlighted, and the PDF can be saved once they're filled.`}
              </p>
            )}
            {plan.reply.problems.length > 0 && <Problems lines={plan.reply.problems} className="mt-3" />}
            <p className="mt-3 text-xs text-fg-faint">
              The event&rsquo;s details and &ldquo;Prepared by&rdquo; stay as they are. You can undo the paste afterwards.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={apply} className={`${BUTTON_BASE} ${BUTTON_STYLES.primary}`}>
                Fill in the report
              </button>
              <button type="button" onClick={() => setPlan(null)} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function Line({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere] text-fg">{items.join(", ")}</dd>
    </div>
  );
}

function Problems({ lines, className = "" }: { lines: string[]; className?: string }) {
  return (
    <ul aria-live="polite" className={`space-y-1 ${className}`}>
      {lines.map((line) => (
        <li key={line} className="flex items-start gap-2 text-sm text-flame-400">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
        </li>
      ))}
    </ul>
  );
}
