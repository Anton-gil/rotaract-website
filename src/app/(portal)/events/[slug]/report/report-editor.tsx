"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { SDGS } from "@/config/club";
import { BUTTON_BASE, BUTTON_STYLES, Card, DocMark, SdgMark, TEXT_LINK } from "@/components/ui";
import { formatNumber, timeAgo } from "@/lib/format";
import {
  coverOf,
  DEFAULT_SECTIONS,
  hintFor,
  newSection,
  REPORT_LIMITS,
  sameGoals,
  sectionLength,
  titleKey,
  toReportInput,
  type Cover,
  type DraftContent,
  type DraftSection,
  type Preparer,
  type ReportDraft,
} from "@/lib/report/draft";
import type { Block } from "@/lib/report/markdown";
import { countGaps, type ReplyRead } from "@/lib/report/reply";
import { DANGER_BUTTON, INPUT, LABEL, Select } from "../../../account/form-bits";
import { saveReportAction } from "./actions";
import { AiCard } from "./ai-card";
import { ReportPreview, useMedia } from "./report-preview";
import { SectionText } from "./section-text";

type EventDefaults = { name: string; tagline: string; sdgs: number[] };

type Status =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string };

type Conflict = { draft: ReportDraft; by: string | null };

/** Save this long after the last change. */
const SAVE_AFTER = 2500;
/** After a failed connection, try again this much later. */
const RETRY_AFTER = 10_000;
/** From here the editor and the PDF sit side by side. */
const SIDE_BY_SIDE = "(min-width: 80rem)";

const sorted = (goals: readonly number[]) => [...goals].sort((a, b) => a - b);

/** The sections of a draft, or the five every report starts with. */
function sectionsOf(draft: ReportDraft | null): DraftSection[] {
  return draft ? draft.sections : DEFAULT_SECTIONS.map((s, i) => newSection(`s${i + 1}`, s.title));
}

/**
 * What gets saved: the cover's fields stay null while they match the event's,
 * and the printed name and position while they match the person picked.
 */
function contentOf(
  cover: Cover,
  sections: DraftSection[],
  notes: string,
  event: EventDefaults,
  people: readonly Preparer[],
): DraftContent {
  const title = cover.title.trim();
  const goals = sorted(cover.sdgs);
  const person = people.find((p) => p.id === cover.preparedBy);
  const name = cover.preparedName.trim();
  const position = cover.preparedPosition.trim();
  return {
    title: title === "" || title === event.name ? null : title,
    subtitle: cover.subtitle.trim() === event.tagline ? null : cover.subtitle.trim(),
    preparedBy: cover.preparedBy,
    preparedName: person && name === person.printed ? null : name,
    preparedPosition: person && position === person.position ? null : position,
    sdgs: sameGoals(goals, sorted(event.sdgs)) ? null : goals,
    notes: notes.trim() || null,
    sections,
  };
}

/** All the text of a section's blocks, for counting gaps. */
const blockText = (blocks: readonly Block[]) =>
  blocks.map((b) => (b.kind === "sub" ? b.text : b.runs.map((r) => r.text).join(""))).join("\n");

/**
 * The report editor: the cover, the event's details, and the sections, saved
 * a few seconds after each change, with the PDF beside it (or a tab away on
 * smaller screens). If someone else saves while you write, nothing is
 * overwritten until you choose whose version to keep.
 */
export function ReportEditor({
  slug,
  fileName,
  event,
  details,
  year,
  people,
  draft,
  defaultPreparer,
  viewerName,
  editEventHref,
}: {
  slug: string;
  fileName: string;
  /** What the cover follows until it's changed here. */
  event: EventDefaults;
  details: { label: string; value: string }[];
  /** "2026 - 2027", under "Prepared by". */
  year: string;
  people: Preparer[];
  draft: ReportDraft | null;
  defaultPreparer: number;
  viewerName: string;
  /** Set when the viewer can edit the event's details. */
  editEventHref: string | null;
}) {
  const [cover, setCover] = useState(() => coverOf(draft, event, people, defaultPreparer));
  const [sections, setSections] = useState(() => sectionsOf(draft));
  const [notes, setNotes] = useState(draft?.notes ?? "");
  /** The report as it was before the last AI paste, to bring back during this visit. */
  const [beforePaste, setBeforePaste] = useState<{ cover: Cover; sections: DraftSection[] } | null>(null);
  /** Goes up when the text is replaced wholesale, so the section editors start again. */
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState<Status>(draft ? { kind: "saved", at: draft.updatedAt } : { kind: "idle" });
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [view, setView] = useState<"write" | "preview">("write");
  const [removing, setRemoving] = useState<string | null>(null);
  const sideBySide = useMedia(SIDE_BY_SIDE);
  const now = useNow(30_000);
  const id = useId();

  // ---------------------------------------------------------------- saving

  const live = useRef({ cover, sections, notes });
  const version = useRef<number | null>(draft?.version ?? null);
  /** Changes made, and changes saved: equal when there's nothing to save. */
  const edits = useRef(0);
  const saved = useRef(0);
  const saving = useRef(false);
  /** A conflict is waiting for a choice. */
  const blocked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    live.current = { cover, sections, notes };
  });

  const schedule = useCallback((ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush.current(), ms);
  }, []);

  useEffect(() => {
    flush.current = async () => {
      clearTimeout(timer.current);
      if (blocked.current || edits.current === saved.current) return;
      if (saving.current) return schedule(800);
      saving.current = true;
      const upTo = edits.current;
      setStatus({ kind: "saving" });
      try {
        const { cover: c, sections: s, notes: n } = live.current;
        const result = await saveReportAction(slug, contentOf(c, s, n, event, people), version.current);
        if (result.ok) {
          version.current = result.version;
          saved.current = upTo;
          if (edits.current === upTo) setStatus({ kind: "saved", at: result.savedAt });
          else {
            setStatus({ kind: "pending" });
            schedule(SAVE_AFTER);
          }
        } else if ("conflict" in result) {
          blocked.current = true;
          setConflict(result.conflict);
          setStatus({ kind: "pending" });
        } else {
          // Something about the text itself; the next change tries again.
          setStatus({ kind: "error", message: result.error });
        }
      } catch {
        setStatus({ kind: "error", message: "Couldn't save. Check your connection; it tries again by itself." });
        schedule(RETRY_AFTER);
      } finally {
        saving.current = false;
      }
    };
  });

  // Save on the way out: leaving the tab, switching apps, or going to another page.
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (edits.current !== saved.current) e.preventDefault();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") void flush.current();
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", hidden);
      void flush.current();
    };
  }, []);

  const changed = useCallback(() => {
    edits.current += 1;
    setStatus((s) => (s.kind === "saving" ? s : { kind: "pending" }));
    schedule(SAVE_AFTER);
  }, [schedule]);

  const conflictRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (conflict) conflictRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [conflict]);

  function loadTheirs() {
    if (!conflict) return;
    const d = conflict.draft;
    setCover(coverOf(d, event, people, defaultPreparer));
    setSections(d.sections);
    setNotes(d.notes ?? "");
    setBeforePaste(null);
    version.current = d.version;
    saved.current = edits.current;
    blocked.current = false;
    setGeneration((g) => g + 1);
    setConflict(null);
    setStatus({ kind: "saved", at: d.updatedAt });
  }

  function keepMine() {
    if (!conflict) return;
    version.current = conflict.draft.version;
    blocked.current = false;
    setConflict(null);
    void flush.current();
  }

  // ---------------------------------------------------------------- editing

  const setCoverField = <K extends keyof Cover>(key: K, value: Cover[K]) => {
    setCover((c) => ({ ...c, [key]: value }));
    changed();
  };

  /** Picking someone under "Prepared by" fills in their name and position as the cover prints them. */
  const choosePreparer = (personId: number | null) => {
    const person = people.find((p) => p.id === personId);
    setCover((c) => ({
      ...c,
      preparedBy: personId,
      preparedName: person?.printed ?? c.preparedName,
      preparedPosition: person?.position ?? c.preparedPosition,
    }));
    changed();
  };

  /**
   * Fills the report from an AI reply: each section in it replaces the one
   * of the same name (or is added), and its title, subtitle and goals replace
   * the cover's. The event's details and "Prepared by" are never touched.
   */
  const applyReply = (reply: ReplyRead) => {
    setBeforePaste({ cover, sections });
    const next = [...sections];
    for (const s of reply.sections) {
      const at = next.findIndex((x) => titleKey(x.title) === titleKey(s.title));
      if (at >= 0) next[at] = { ...next[at], blocks: s.blocks };
      else if (next.length < REPORT_LIMITS.sections) next.push({ ...newSection(crypto.randomUUID(), s.title), blocks: s.blocks });
    }
    setSections(next);
    setCover((c) => ({
      ...c,
      title: reply.title ?? c.title,
      subtitle: reply.subtitle ?? c.subtitle,
      sdgs: reply.sdgs ?? c.sdgs,
    }));
    setGeneration((g) => g + 1);
    changed();
  };

  const undoPaste = () => {
    if (!beforePaste) return;
    setCover(beforePaste.cover);
    setSections(beforePaste.sections);
    setBeforePaste(null);
    setGeneration((g) => g + 1);
    changed();
  };

  const updateSection = (sectionId: string, patch: Partial<DraftSection>) => {
    setSections((list) => list.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)));
    changed();
  };

  const moveSection = (index: number, by: -1 | 1) => {
    setSections((list) => {
      const next = [...list];
      const [s] = next.splice(index, 1);
      next.splice(index + by, 0, s);
      return next;
    });
    changed();
  };

  const removeSection = (sectionId: string) => {
    setSections((list) => list.filter((s) => s.id !== sectionId));
    setRemoving(null);
    changed();
  };

  const newTitle = useRef<string | null>(null);
  const addSection = () => {
    const sectionId = crypto.randomUUID();
    newTitle.current = sectionId;
    setSections((list) => [...list, newSection(sectionId)]);
    changed();
  };
  useEffect(() => {
    if (!newTitle.current) return;
    document.getElementById(`${id}-title-${newTitle.current}`)?.focus();
    newTitle.current = null;
  }, [sections, id]);

  // ---------------------------------------------------------------- the PDF

  const input = useMemo(
    () => toReportInput({ cover, eventName: event.name, year, details, sections }),
    [cover, event.name, year, details, sections],
  );
  const focusIndex = sections.findIndex((s) => s.id === focus);

  // Gaps the AI left ("[TO FILL: …]"): where they are, and the PDF waits until they're filled.
  const gaps = sections
    .map((s) => ({ id: s.id, title: s.title.trim() || "Untitled section", count: countGaps(blockText(s.blocks)) }))
    .filter((g) => g.count > 0);
  const coverGaps = countGaps(`${cover.title}\n${cover.subtitle}`);
  const gapTotal = gaps.reduce((n, g) => n + g.count, 0) + coverGaps;
  const blockedBy = gapTotal > 0 ? `Fill the ${gapTotal === 1 ? "gap" : `${gapTotal} gaps`} marked [TO FILL] first.` : null;

  // ---------------------------------------------------------------- page

  const writing = (
    <div className="min-w-0 space-y-4">
      <AiCard
        notes={notes}
        onNotes={(value) => {
          setNotes(value);
          changed();
        }}
        facts={{
          eventName: event.name,
          tagline: event.tagline,
          details,
          sections: sections.map((s) => s.title.trim()).filter(Boolean),
          picked: cover.sdgs,
        }}
        current={sections.map((s) => ({ title: s.title, written: s.blocks.length > 0 }))}
        onApply={applyReply}
      />
      {beforePaste && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm text-fg-muted">
          The AI&rsquo;s reply is in. Not what you wanted?
          <button type="button" onClick={undoPaste} className={TEXT_LINK}>
            Undo the paste
          </button>
        </p>
      )}
      <Card className="p-5 sm:p-6">
        <CardTitle>Cover</CardTitle>
        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor={`${id}-title`} className={LABEL}>
              Title
            </label>
            <input
              id={`${id}-title`}
              value={cover.title}
              maxLength={REPORT_LIMITS.title}
              placeholder={event.name}
              autoComplete="off"
              onChange={(e) => setCoverField("title", e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor={`${id}-subtitle`} className={LABEL}>
              Subtitle <span className="font-normal text-fg-faint">(optional)</span>
            </label>
            <input
              id={`${id}-subtitle`}
              value={cover.subtitle}
              maxLength={REPORT_LIMITS.subtitle}
              autoComplete="off"
              onChange={(e) => setCoverField("subtitle", e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor={`${id}-prepared`} className={LABEL}>
              Prepared by
            </label>
            <Select
              id={`${id}-prepared`}
              value={cover.preparedBy === null ? "" : String(cover.preparedBy)}
              onChange={(e) => choosePreparer(e.target.value ? Number(e.target.value) : null)}
            >
              {cover.preparedBy === null && <option value="">Choose someone</option>}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor={`${id}-prepared-name`} className={LABEL}>
                  Name as printed
                </label>
                <input
                  id={`${id}-prepared-name`}
                  value={cover.preparedName}
                  maxLength={REPORT_LIMITS.preparedName}
                  autoComplete="off"
                  placeholder="Rtr. Your Name"
                  onChange={(e) => setCoverField("preparedName", e.target.value)}
                  className={INPUT}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor={`${id}-prepared-position`} className={LABEL}>
                  Position as printed
                </label>
                <input
                  id={`${id}-prepared-position`}
                  value={cover.preparedPosition}
                  maxLength={REPORT_LIMITS.preparedPosition}
                  autoComplete="off"
                  placeholder="Editorial Board Head"
                  onChange={(e) => setCoverField("preparedPosition", e.target.value)}
                  className={INPUT}
                />
              </div>
            </div>
            <p className="mt-1.5 px-4 text-xs text-fg-faint">
              For this report only; under them the cover prints {year}. Picking someone else fills these in again.
            </p>
          </div>
          <fieldset>
            <legend className={LABEL}>Sustainable Development Goals</legend>
            <p className="-mt-1 mb-3 text-xs text-fg-faint">The cover shows these at the bottom. They start as the event&rsquo;s.</p>
            <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              {SDGS.map((g) => (
                <li key={g.n} className="min-w-0">
                  <label className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-edge bg-surface-2/40 p-2 pr-3 transition-colors hover:border-edge-strong has-[:checked]:border-gold-400 has-[:checked]:bg-surface-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold-400">
                    <input
                      type="checkbox"
                      checked={cover.sdgs.includes(g.n)}
                      onChange={(e) =>
                        setCoverField(
                          "sdgs",
                          e.target.checked ? sorted([...cover.sdgs, g.n]) : cover.sdgs.filter((n) => n !== g.n),
                        )
                      }
                      className="sr-only"
                    />
                    <span className="opacity-45 grayscale transition group-has-[:checked]:opacity-100 group-has-[:checked]:grayscale-0">
                      <SdgMark n={g.n} size="sm" />
                    </span>
                    <span className="min-w-0 flex-1 text-xs leading-snug text-fg-muted group-has-[:checked]:text-fg">{g.name}</span>
                    <span className="invisible group-has-[:checked]:visible">
                      <DocMark state="filed" size="sm" />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-4">
          <CardTitle>Event details</CardTitle>
          {editEventHref && (
            <Link href={editEventHref} className={`${TEXT_LINK} shrink-0 text-sm`}>
              Edit event
            </Link>
          )}
        </div>
        <p className="mt-1.5 text-sm text-fg-muted">From the event&rsquo;s page, so nobody types them twice.</p>
        {details.length > 0 ? (
          <dl className="mt-3 divide-y divide-edge text-sm">
            {details.map((d) => (
              <div key={d.label} className="flex gap-4 py-2">
                <dt className="w-28 shrink-0 text-fg-muted">{d.label}</dt>
                <dd className="min-w-0 [overflow-wrap:anywhere] text-fg">{d.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-fg-muted">
            None yet. {editEventHref ? "Add the date, time, venue and chairpersons on Edit event." : "The chairpersons can add them."}
          </p>
        )}
      </Card>

      {gapTotal > 0 && (
        <div aria-live="polite" className="flex items-start gap-2 px-1 text-sm">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
          <p className="min-w-0 text-fg-muted">
            <span className="font-medium text-flame-400">
              {gapTotal === 1 ? "1 gap" : `${gapTotal} gaps`} marked [TO FILL]
            </span>{" "}
            to fill before the PDF can be saved:{" "}
            {coverGaps > 0 && <span>the cover{gaps.length > 0 ? ", " : ""}</span>}
            {gaps.map((g, i) => (
              <span key={g.id}>
                <a href={`#section-${g.id}`} className={TEXT_LINK}>
                  {g.title}
                </a>
                {g.count > 1 ? ` (${g.count})` : ""}
                {i < gaps.length - 1 ? ", " : ""}
              </span>
            ))}
            .
          </p>
        </div>
      )}

      {sections.map((s, i) => {
        const length = sectionLength(s.blocks);
        const over = length > REPORT_LIMITS.sectionText;
        const name = s.title.trim() || "this section";
        return (
          <Card key={s.id} id={`section-${s.id}`} className="scroll-mt-24 p-4 sm:p-5">
            <div className="flex items-center gap-1.5">
              <label htmlFor={`${id}-title-${s.id}`} className="sr-only">
                Section title
              </label>
              <input
                id={`${id}-title-${s.id}`}
                value={s.title}
                maxLength={REPORT_LIMITS.sectionTitle}
                placeholder="Section title"
                autoComplete="off"
                onFocus={() => setFocus(s.id)}
                onChange={(e) => updateSection(s.id, { title: e.target.value })}
                className={`${INPUT} mr-1 font-semibold`}
              />
              <RoundButton label={`Move ${name} up`} disabled={i === 0} onPress={() => moveSection(i, -1)}>
                <ArrowUp aria-hidden className="size-4" strokeWidth={2} />
              </RoundButton>
              <RoundButton label={`Move ${name} down`} disabled={i === sections.length - 1} onPress={() => moveSection(i, 1)}>
                <ArrowDown aria-hidden className="size-4" strokeWidth={2} />
              </RoundButton>
              <RoundButton
                label={`Remove ${name}`}
                onPress={() => (s.blocks.length > 0 ? setRemoving(s.id) : removeSection(s.id))}
              >
                <Trash2 aria-hidden className="size-4" strokeWidth={2} />
              </RoundButton>
            </div>
            {removing === s.id && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-surface-2 p-3">
                <p className="w-full text-sm text-fg-muted">Remove {s.title.trim() ? `“${s.title.trim()}”` : "this section"} and its text?</p>
                <button type="button" onClick={() => removeSection(s.id)} className={`${BUTTON_BASE} ${DANGER_BUTTON}`}>
                  Remove
                </button>
                <button type="button" autoFocus onClick={() => setRemoving(null)} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
                  Keep it
                </button>
              </div>
            )}
            <div className="mt-3">
              <SectionText
                key={`${s.id}-${generation}`}
                initial={s.blocks}
                label={s.title.trim() || "Untitled section"}
                hint={hintFor(s.title)}
                onChange={(blocks) => updateSection(s.id, { blocks })}
                onFocus={() => setFocus(s.id)}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-fg-muted">
                <input
                  type="checkbox"
                  checked={s.newPage}
                  onChange={(e) => updateSection(s.id, { newPage: e.target.checked })}
                  className="size-4 accent-gold-400"
                />
                Start on a new page
              </label>
              {length > REPORT_LIMITS.sectionText * 0.8 && (
                <p className={`tabular text-xs ${over ? "font-medium text-flame-400" : "text-fg-faint"}`}>
                  {formatNumber(length)} of {formatNumber(REPORT_LIMITS.sectionText)} characters
                  {over ? ". Split it into two sections." : ""}
                </p>
              )}
            </div>
          </Card>
        );
      })}

      <div>
        <button
          type="button"
          onClick={addSection}
          disabled={sections.length >= REPORT_LIMITS.sections}
          className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary} disabled:opacity-50`}
        >
          <Plus aria-hidden className="size-4" strokeWidth={2.2} />
          Add a section
        </button>
        {sections.length >= REPORT_LIMITS.sections && (
          <p className="mt-2 text-xs text-fg-faint">A report can have up to {REPORT_LIMITS.sections} sections.</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <SaveLine status={status} now={now} />

      {conflict && (
        <div ref={conflictRef}>
          <Card tone="alert" className="p-5 sm:p-6">
            {conflict.by === viewerName ? (
              <>
                <p className="text-sm font-medium text-fg">
                  You saved this report in another tab {timeAgo(conflict.draft.updatedAt, now)}.
                </p>
                <p className="mt-1 text-sm text-fg-muted">
                  Nothing has been overwritten. Load that version (the changes made here since go), or keep this one (it
                  replaces that).
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-fg">
                  {conflict.by ?? "Someone"} saved this report {timeAgo(conflict.draft.updatedAt, now)}, while you were writing.
                </p>
                <p className="mt-1 text-sm text-fg-muted">
                  Nothing has been overwritten. Load their version (your changes since go), or keep yours (it replaces theirs).
                </p>
              </>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={loadTheirs} className={`${BUTTON_BASE} ${BUTTON_STYLES.primary}`}>
                {conflict.by === viewerName ? "Load that version" : "Load their version"}
              </button>
              <button type="button" onClick={keepMine} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
                {conflict.by === viewerName ? "Keep this one" : "Keep mine"}
              </button>
            </div>
          </Card>
        </div>
      )}

      {!sideBySide && (
        <div role="tablist" aria-label="Write or preview" className="flex gap-1.5">
          {(["write", "preview"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                view === v ? "bg-gold-400 text-on-gold" : "text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              {v === "write" ? "Write" : "Preview"}
            </button>
          ))}
        </div>
      )}

      {sideBySide ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)] items-start gap-6">
          {writing}
          <div className="sticky top-6">
            <ReportPreview
              input={input}
              fileName={fileName}
              focus={focusIndex < 0 ? null : focusIndex}
              blocked={blockedBy}
              driveSlug={slug}
              tall
            />
          </div>
        </div>
      ) : (
        <>
          {/* Hidden rather than removed, so the editors keep their place and undo history. */}
          <div className={view === "write" ? "" : "hidden"}>{writing}</div>
          {view === "preview" && (
            <ReportPreview
              input={input}
              fileName={fileName}
              focus={focusIndex < 0 ? null : focusIndex}
              blocked={blockedBy}
              driveSlug={slug}
            />
          )}
        </>
      )}
    </div>
  );
}

function SaveLine({ status, now }: { status: Status; now: number }) {
  return (
    <div aria-live="polite" className="min-h-5 text-sm">
      {status.kind === "error" ? (
        <p className="flex items-start gap-2 font-medium text-flame-400">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{status.message}</span>
        </p>
      ) : (
        <p className="text-fg-faint">
          {status.kind === "idle"
            ? "Saves by itself as you write."
            : status.kind === "pending"
              ? "Not saved yet"
              : status.kind === "saving"
                ? "Saving…"
                : now
                  ? `Saved ${timeAgo(status.at, now)}`
                  : "Saved"}
        </p>
      )}
    </div>
  );
}

function CardTitle({ children }: { children: ReactNode }) {
  return <h2 className="font-display text-2xl font-bold uppercase leading-none text-fg">{children}</h2>;
}

function RoundButton({
  label,
  disabled = false,
  onPress,
  children,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onPress}
      className="grid size-10 shrink-0 place-items-center rounded-full border border-edge text-fg-muted transition-colors hover:border-gold-400 hover:text-gold-300 disabled:pointer-events-none disabled:opacity-35"
    >
      {children}
    </button>
  );
}

/** The time, updated every `every` ms; 0 while rendering on the server, so the page matches when it loads. */
function useNow(every: number): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const t = setInterval(onChange, every);
      return () => clearInterval(t);
    },
    [every],
  );
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / every) * every,
    () => 0,
  );
}
