import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  AVENUES,
  DOC_TYPES,
  DUE_OFFSETS,
  NEWSLETTER_FOLDER,
  REVIEWED_DOCS,
  SDGS,
  WORKING_FOLDER,
  type DocType,
} from "@/config/club";
import { requireUser } from "@/lib/auth";
import { canEditEvent, docKey, listTasks, type EventLayer, type Review, type Task } from "@/lib/events";
import { noBillsMark } from "@/lib/event-settings";
import {
  addDays,
  daysBetween,
  formatBytes,
  formatDate,
  formatDuration,
  formatNumber,
  formatTime,
  plural,
  today,
} from "@/lib/format";
import { displayName, listPeople } from "@/lib/people";
import { getPortal, type PortalEvent } from "@/lib/portal";
import { canEditReport, reportDraftSavedAt } from "@/lib/reports";
import { can } from "@/lib/roles";
import { acceptFor, permissionFor, uploadGate } from "@/lib/uploads";
import { dueText, dutyFor, type Duty } from "@/lib/work";
import { BillsSwitch } from "@/components/bills-switch";
import { MediaGrid, type MediaItem } from "@/components/media-grid";
import { UploadButton } from "@/components/upload-button";
import {
  Card,
  docLabel,
  DocMark,
  docState,
  DocStrip,
  EventStatus,
  FileRow,
  LinkButton,
  PageHeader,
  Scoreline,
  SdgMark,
  Section,
  SnapshotNote,
  TEXT_LINK,
  type DocState,
} from "@/components/ui";
import type { FormState } from "../../account/form-bits";
import { personOptions, type PersonOption } from "../event-fields";
import { reviewDocAction, saveDocPlanAction, setNoBillsAction, taskAction } from "./actions";
import { AddTaskForm, DocPlanForm, ReviewControls, TaskMark, TaskRemove, TaskToggle } from "./event-controls";

const MEDIA_PREVIEW = 24;
const BACK = { href: "/events", label: "All events" };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function EventPage(props: PageProps<"/events/[slug]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <EventDetail params={props.params} />
    </Suspense>
  );
}

/** What the document cards and the task list need to know about the reader and the club. */
type Ctx = {
  event: PortalEvent;
  layer: EventLayer;
  /** Today, yyyy-mm-dd. */
  day: string;
  nameOf: (id: number) => string;
  treasurers: number[];
  /** Can edit the event, give out documents and add tasks. */
  editor: boolean;
  /** Can approve documents or ask for changes. */
  reviewer: boolean;
  userId: number;
  options: PersonOption[];
};

async function EventDetail({ params }: { params: PageProps<"/events/[slug]">["params"] }) {
  const { slug } = await params;
  const portal = await getPortal();
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) notFound();
  const user = await requireUser();
  const [people, tasks, gate, bills, draftSavedAt] = await Promise.all([
    listPeople(),
    listTasks({ slug }),
    uploadGate(),
    billsFooter(event, can(user.role, "bills")),
    reportDraftSavedAt(slug),
  ]);
  const names = new Map(people.map((p) => [p.id, displayName(p)]));
  const ctx: Ctx = {
    event,
    layer: portal.layer,
    day: today(),
    nameOf: (id) => names.get(id) ?? "someone no longer here",
    treasurers: people.filter((p) => p.active && p.role === "treasurer").map((p) => p.id),
    editor: canEditEvent(user, slug, portal.layer),
    reviewer: can(user.role, "review"),
    userId: user.id,
    options: personOptions(people, displayName),
  };
  const chairs = (portal.layer.chairs.get(slug) ?? []).map(ctx.nameOf);

  const live = portal.data.source === "live";
  const media = event.photos + event.videos;
  const photoFolder = event.docs.photos.folders[0];
  const planning = event.working.filter((f) => f.category !== "image" && f.category !== "video");
  // The Upload button for one document card, when this person may upload that type.
  const uploadControl = (type: DocType, label: string): ReactNode => {
    if (!gate.open) return null;
    if (!can(user.role, permissionFor(type))) {
      return type === "bills" ? <p className="text-xs text-fg-faint">The Treasurer or the President uploads bills.</p> : null;
    }
    return (
      <UploadButton
        event={event.slug}
        type={type}
        label={label}
        multiple={type === "photos" || type === "bills"}
        accept={acceptFor(type)}
      />
    );
  };

  return (
    <>
      <PageHeader
        back={BACK}
        eyebrow={eyebrow(event) || undefined}
        title={event.name}
        description={[event.tagline, whenAndWhere(event)].filter(Boolean).join(" · ")}
        actions={
          ctx.editor ? (
            <LinkButton href={`/events/${slug}/edit`} variant="secondary">
              Edit event
            </LinkButton>
          ) : undefined
        }
      />

      <div className="space-y-10">
        <div className="space-y-4">
          <Hero event={event} media={media} />
          <EventSheet event={event} chairs={chairs} editor={ctx.editor} />
        </div>

        <Section title="Documents">
          {!gate.open && can(user.role, "upload") && <p className="mb-3 text-xs text-fg-faint">{gate.reason}</p>}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {DOC_TYPES.map((d) => (
              <DocCard
                key={d.key}
                ctx={ctx}
                type={d.key}
                folder={d.folder}
                upload={uploadControl(d.key, d.label)}
                studio={d.key === "report" ? reportStudioLink(slug, canEditReport(user, slug, portal.layer), draftSavedAt) : null}
                footer={d.key === "bills" ? bills : null}
              />
            ))}
          </div>
        </Section>

        <Tasks ctx={ctx} tasks={tasks} />

        {media > 0 && (
          <Section
            id="photos"
            title="Photos and videos"
            note={live ? mediaSummary(event) : undefined}
            action={
              photoFolder ? (
                <Link href={`/media?album=${encodeURIComponent(photoFolder.path)}`} className={TEXT_LINK}>
                  View all
                </Link>
              ) : null
            }
          >
            {live ? (
              <>
                <MediaGrid items={toMedia(event.docs.photos.files.slice(0, MEDIA_PREVIEW))} />
                {media > MEDIA_PREVIEW && (
                  <p className="mt-3 text-xs text-fg-faint">
                    Showing the first {MEDIA_PREVIEW} of {formatNumber(media)}.
                  </p>
                )}
              </>
            ) : (
              <MediaFigures event={event} />
            )}
          </Section>
        )}

        {(planning.length > 0 || event.articles.length > 0) && (
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
            {planning.length > 0 && (
              <Section title="Planning files" note={`in ${WORKING_FOLDER}`}>
                <Card className="p-3">
                  <FileList files={planning} more={event.working.length - planning.length} />
                </Card>
              </Section>
            )}
            {event.articles.length > 0 && (
              <Section title="In the newsletter" note={`in ${NEWSLETTER_FOLDER}`}>
                <Card className="p-3">
                  <FileList files={event.articles} />
                </Card>
              </Section>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** "Event 07 · Community Service" */
function eyebrow(event: PortalEvent): string {
  const r = event.record;
  const avenue = r?.avenue ? AVENUES.find((a) => a.key === r.avenue)?.label : null;
  return [r?.number ? `Event ${String(r.number).padStart(2, "0")}` : null, avenue].filter(Boolean).join(" · ");
}

/** "Sat 12 Jul 2026, 10:00 am · LICET seminar hall", or the span of file dates when no date is set. */
function whenAndWhere(event: PortalEvent): string {
  const r = event.record;
  const venue = r?.venue ?? null;
  if (!event.date) return [fileDates(event.firstDate, event.lastDate), venue].filter(Boolean).join(" · ");
  const time = formatTime(r?.time);
  const day = WEEKDAYS[new Date(`${event.date}T00:00:00Z`).getUTCDay()];
  return [`${day} ${formatDate(event.date)}${time ? `, ${time}` : ""}`, venue].filter(Boolean).join(" · ");
}

/** "Files dated 3 Aug to 12 Sep 2026": the span of the event's files on Drive. */
function fileDates(first: string | null, last: string | null): string {
  if (!first && !last) return "No files on Drive yet";
  if (!first || !last || first.slice(0, 10) === last.slice(0, 10)) return `Files dated ${formatDate(first ?? last)}`;
  return `Files dated ${formatDate(first, first.slice(0, 4) === last.slice(0, 4))} to ${formatDate(last)}`;
}

/** "120 photos · 4 videos · 1.2 GB" */
function mediaSummary(event: PortalEvent): string {
  return [
    event.photos > 0 ? plural(event.photos, "photo") : null,
    event.videos > 0 ? plural(event.videos, "video") : null,
    formatBytes(event.mediaBytes),
  ]
    .filter(Boolean)
    .join(" · ");
}

function toMedia(files: PortalEvent["working"]): MediaItem[] {
  return files.flatMap((f) =>
    f.id && (f.category === "image" || f.category === "video")
      ? [{ id: f.id, name: f.name.trim(), category: f.category, duration: formatDuration(f.durationMs), link: f.link }]
      : [],
  );
}

/** Where a document mark jumps to: its card, or the photo grid when there are photos. */
function anchorFor(type: DocType, media: number) {
  return type === "photos" && media > 0 ? "#photos" : `#doc-${type}`;
}

/** "17 Oct" this year, "17 Oct 2025" otherwise. */
const shortDate = (iso: string, day: string) => formatDate(iso, iso.slice(0, 4) === day.slice(0, 4));

// ------------------------------------------------------------ hero

/**
 * The scoreboard at the top, like the "VS" header of a match: filed against
 * missing, the event date (or the span of file dates) in the middle, and the
 * six marks. A complete event gets the page's one gold card, with the
 * scoreboard set in a dark inset.
 */
function Hero({ event, media }: { event: PortalEvent; media: number }) {
  const filed = event.expects.filter((k) => event.present.includes(k)).length;
  const gold = event.complete;
  const waiting = event.waiting.length;
  const top = (
    <div className="flex items-center justify-between gap-3">
      <p className={`text-sm ${gold ? "font-medium text-on-gold/80" : "text-fg-muted"}`}>
        {plural(event.expects.length, "document")} needed
        {waiting > 0 && <span className={gold ? "" : "text-gold-300"}> · {waiting} to review</span>}
      </p>
      <EventStatus missing={event.missing.length} onGold={gold} />
    </div>
  );
  const middle = event.date ? (
    <DateSlot first={event.date} last={event.date} label={whenAndWhere(event)} />
  ) : (
    <DateSlot first={event.firstDate} last={event.lastDate} label={fileDates(event.firstDate, event.lastDate)} />
  );
  const board = (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-center lg:gap-10">
      <Scoreline size="lg" filed={filed} missing={event.missing.length} middle={middle} />
      <DocLinks event={event} media={media} />
    </div>
  );
  return gold ? (
    <Card tone="gold" className="p-3 sm:p-4">
      <div className="px-2 pb-3 pt-1 sm:px-3">{top}</div>
      <div className="rounded-2xl bg-on-gold p-4 sm:p-6">{board}</div>
    </Card>
  ) : (
    <Card className="p-5 sm:p-6">
      <div className="mb-6">{top}</div>
      {board}
    </Card>
  );
}

/** The scoreline's middle slot, like a match clock: "12 JUL / to / 4 NOV / 2026". */
function DateSlot({ first, last, label }: { first: string | null; last: string | null; label: string }) {
  if (!first) return <span className="block py-1 text-fg-faint">No date yet</span>;
  const a = first.slice(0, 10);
  const b = (last ?? first).slice(0, 10);
  const year = a.slice(0, 4) === b.slice(0, 4) ? a.slice(0, 4) : `${a.slice(0, 4)}–${b.slice(2, 4)}`;
  const day = "block whitespace-nowrap font-display text-xl font-bold uppercase leading-none text-fg";
  return (
    <span className="relative block">
      <span aria-hidden className="block">
        <span className={day}>{formatDate(a, true)}</span>
        {a !== b && (
          <>
            <span className="block py-0.5 text-[11px] leading-none text-fg-faint">to</span>
            <span className={day}>{formatDate(b, true)}</span>
          </>
        )}
        <span className="mt-1 block">{year}</span>
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

const STATE_WORD: Record<DocState, string> = {
  filed: "Filed",
  waiting: "To review",
  missing: "Missing",
  na: "Not needed",
};
const STATE_TEXT: Record<DocState, string> = {
  filed: "font-semibold text-gold-300",
  waiting: "font-semibold text-gold-300",
  missing: "font-semibold text-flame-400",
  na: "text-fg-faint",
};

/** The six marks, each one a link down to its document. */
function DocLinks({ event, media }: { event: PortalEvent; media: number }) {
  return (
    <div className="relative">
      <div aria-hidden>
        <DocStrip size="xl" present={event.present} expects={event.expects} waiting={event.waiting} />
      </div>
      <ul className="absolute inset-0 grid grid-cols-6 gap-1">
        {DOC_TYPES.map((d) => {
          const state = docState(d.key, event.present, event.expects, event.waiting);
          return (
            <li key={d.key} className="flex min-w-0">
              <a
                href={anchorFor(d.key, media)}
                title={`${d.label}: ${STATE_WORD[state].toLowerCase()}`}
                className="relative flex-1 rounded-2xl transition-colors hover:bg-fg/5"
              >
                <span className="sr-only">
                  {d.label}: {STATE_WORD[state].toLowerCase()}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Chairpersons and SDGs under the scoreboard. For an event with neither, the
 * people who can edit it get a line asking for the details instead.
 */
function EventSheet({ event, chairs, editor }: { event: PortalEvent; chairs: string[]; editor: boolean }) {
  const sdgs = event.record?.sdgs ?? [];
  if (chairs.length === 0 && sdgs.length === 0) {
    if (!editor) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-surface-2 px-5 py-4">
        <p className="min-w-0 flex-1 text-sm text-fg-muted">
          {event.date
            ? "No chairpersons or SDGs yet."
            : "Add the date, chairpersons and SDGs, and each document gets someone to file it and a due date."}
        </p>
        <Link href={`/events/${event.slug}/edit`} className={TEXT_LINK}>
          Add details
        </Link>
      </div>
    );
  }
  const heading = "text-xs font-medium uppercase tracking-wide text-fg-muted";
  return (
    <Card className="grid grid-cols-1 gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] md:gap-10">
      <div className="min-w-0">
        <h2 className={heading}>Chairpersons</h2>
        {chairs.length > 0 ? (
          <ul className="mt-2 space-y-1.5">
            {chairs.map((name, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                <span className="break-words font-display text-2xl font-bold uppercase leading-tight text-fg">{name}</span>
                {i > 0 && <span className="text-xs text-fg-faint">co-chair</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-fg-faint">Not set</p>
        )}
      </div>
      <div className="min-w-0">
        <h2 className={heading}>Sustainable Development Goals</h2>
        {sdgs.length > 0 ? (
          <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {sdgs.map((n) => (
              <li key={n} className="flex min-w-0 items-center gap-3">
                <SdgMark n={n} size="sm" />
                <span className="min-w-0 text-sm leading-snug text-fg">{SDGS.find((g) => g.n === n)?.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-fg-faint">None chosen</p>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------ documents

/**
 * Under the Bills card: the "No bills for this event" switch for the
 * Treasurer, President and System admin; for everyone else, a line saying
 * the event was marked as having no bills (or nothing).
 */
async function billsFooter(event: PortalEvent, canChange: boolean): Promise<ReactNode> {
  if (!event.billsAsked) return null;
  const mark = event.noBills ? await noBillsMark(event.slug) : null;
  const note = mark ? `Marked as having no bills${mark.by ? ` by ${mark.by}` : ""} on ${formatDate(mark.at)}.` : null;
  if (canChange) return <BillsSwitch noBills={event.noBills} note={note} action={setNoBillsAction.bind(null, event.slug)} />;
  return note ? <p className="text-xs text-fg-faint">{note}</p> : null;
}

/**
 * The way into the Report Studio, on the Report card: "Write report" (or
 * "Continue the report") for whoever can write it; "Read the draft" for
 * everyone else, once someone has started one.
 */
function reportStudioLink(slug: string, canWrite: boolean, draftSavedAt: string | null): ReactNode {
  if (!canWrite && !draftSavedAt) return null;
  return (
    <LinkButton href={`/events/${slug}/report`} variant={canWrite ? "primary" : "secondary"}>
      {canWrite ? (draftSavedAt ? "Continue the report" : "Write report") : "Read the draft"}
    </LinkButton>
  );
}

function DocCard({
  ctx,
  type,
  folder,
  upload,
  studio,
  footer,
}: {
  ctx: Ctx;
  type: DocType;
  folder: string;
  /** The Upload button (or a line saying who uploads this type). */
  upload?: ReactNode;
  /** The Report card's way into the Report Studio. */
  studio?: ReactNode;
  /** Extra controls under the card's contents. */
  footer?: ReactNode;
}) {
  const { event } = ctx;
  const slot = event.docs[type];
  const state = docState(type, event.present, event.expects, event.waiting);
  const review = ctx.layer.reviews.get(docKey(event.slug, type));
  const plan = ctx.layer.plans.get(docKey(event.slug, type));
  const duty = dutyFor(event, type, ctx.layer, ctx.treasurers, ctx.day);
  const changes = event.changes.includes(type);
  const approved = state === "filed" && review?.decision === "approved";
  const word = changes ? "Changes asked" : approved ? "Approved" : STATE_WORD[state];
  const count = slot.files.length;
  const latest = count > 1 ? slot.files.findIndex((f) => /updated|final/i.test(f.name)) : -1;
  const reviewable = ctx.reviewer && REVIEWED_DOCS.includes(type) && count > 0 && event.expects.includes(type);
  const plannable = ctx.editor && event.asked.includes(type) && !(type === "bills" && event.noBills);

  return (
    <Card id={`doc-${type}`} tone={state === "missing" ? "alert" : "default"} className="scroll-mt-24 p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <DocMark state={state} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-2xl font-bold uppercase leading-none text-fg">{docLabel(type)}</h3>
          <p className="mt-1 truncate text-xs text-fg-faint">{count > 0 ? `${plural(count, "file")} in ${folder}` : folder}</p>
        </div>
        <span className={`shrink-0 text-sm ${STATE_TEXT[state]}`}>{word}</span>
      </div>

      <DocLines ctx={ctx} type={type} state={state} duty={duty} review={review} />

      <div className="mt-4">
        {count === 0 ? (
          <NothingFiled event={event} type={type} folder={folder} />
        ) : type === "photos" ? (
          <p className="text-sm text-fg-muted">
            {mediaSummary(event)}.{" "}
            <a href="#photos" className={TEXT_LINK}>
              See them below
            </a>
          </p>
        ) : (
          <div className="-mx-2">
            <FileList files={slot.files} latest={latest} />
          </div>
        )}
      </div>
      {(studio || upload) && (
        <div className="mt-4 flex flex-wrap items-start gap-2">
          {studio}
          {upload}
        </div>
      )}
      {reviewable && (
        <div className="mt-4">
          <ReviewControls action={reviewDocAction.bind(null, event.slug, type)} canApprove={state === "waiting" || changes} />
        </div>
      )}
      {plannable && (
        <div className="mt-4">
          <DocPlanForm
            action={saveDocPlanAction.bind(null, event.slug, type)}
            label={docLabel(type).toLowerCase()}
            people={ctx.options}
            assigneeId={plan?.assigneeId ?? null}
            due={plan?.due ?? ""}
            defaultOwners={defaultOwners(ctx, type)}
            defaultDue={event.date ? shortDate(addDays(event.date, DUE_OFFSETS[type]), ctx.day) : null}
            notNeeded={event.notNeeded.includes(type)}
            canMarkNotNeeded={type !== "bills"}
          />
        </div>
      )}
      {footer && <div className="mt-4">{footer}</div>}
    </Card>
  );
}

/** Who owes a document when nobody is picked by hand (mirrors dutyFor in lib/work.ts). */
function defaultOwners(ctx: Ctx, type: DocType): string {
  if (!ctx.event.record) return "nobody yet";
  if (type === "bills" && ctx.treasurers.length > 0) return `the Treasurer (${ctx.treasurers.map(ctx.nameOf).join(", ")})`;
  const chairs = (ctx.layer.chairs.get(ctx.event.slug) ?? []).map(ctx.nameOf);
  return chairs.length > 0 ? `the chairpersons (${chairs.join(", ")})` : "the chairpersons (none set yet)";
}

/**
 * The lines under a document's name: who owes it and by when (or how late),
 * what the approver said, or who approved it.
 */
function DocLines({
  ctx,
  type,
  state,
  duty,
  review,
}: {
  ctx: Ctx;
  type: DocType;
  state: DocState;
  duty: Duty;
  review: Review | undefined;
}) {
  const { event, day } = ctx;
  const lines: { text: string; tone: "flame" | "gold" | "muted" | "faint" }[] = [];
  const by = (r: Review) => (r.by ? ctx.nameOf(r.by) : "an approver");

  if (event.notNeeded.includes(type)) {
    lines.push({ text: "Marked not needed for this event.", tone: "faint" });
  } else if (event.changes.includes(type) && review) {
    lines.push({
      text: `${by(review)} asked for changes on ${shortDate(review.at, day)}${review.note ? `: “${review.note}”` : "."}`,
      tone: "flame",
    });
  } else if (state === "waiting") {
    const at = ctx.layer.uploads.get(docKey(event.slug, type));
    lines.push({
      text: `Uploaded${at ? ` ${shortDate(at, day)}` : ""}, waiting for the President, the Vice President or the faculty coordinator.`,
      tone: "gold",
    });
  } else if (state === "filed" && review?.decision === "approved") {
    lines.push({ text: `Approved by ${by(review)} on ${shortDate(review.at, day)}.`, tone: "faint" });
  }

  if (duty.owed) {
    const who = duty.owners.length > 0 ? duty.owners.map(ctx.nameOf).join(", ") : "Not given to anyone yet";
    lines.push({
      text: [who, dueText(duty.due, duty.late, day)].filter(Boolean).join(" · "),
      tone: duty.late > 0 ? "flame" : duty.owners.length > 0 ? "muted" : "faint",
    });
  }

  if (lines.length === 0) return null;
  const tone = { flame: "font-medium text-flame-400", gold: "text-gold-300", muted: "text-fg-muted", faint: "text-fg-faint" };
  return (
    <div className="mt-3 space-y-1">
      {lines.map((l) => (
        <p key={l.text} className={`break-words text-sm leading-snug ${tone[l.tone]}`}>
          {l.text}
        </p>
      ))}
    </div>
  );
}

function FileList({ files, latest = -1, more = 0 }: { files: PortalEvent["working"]; latest?: number; more?: number }) {
  return (
    <>
      <ul className="space-y-0.5">
        {files.map((f, i) => (
          <li key={f.path}>
            <FileRow item={f} badge={i === latest ? "Latest" : undefined} />
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className="mt-2 px-2 pb-1 text-xs text-fg-faint">
          Plus {plural(more, "photo or video", "photos and videos")} in the same folder.
        </p>
      )}
    </>
  );
}

function NothingFiled({ event, type, folder }: { event: PortalEvent; type: DocType; folder: string }) {
  const expected = event.expects.includes(type);
  const folderExists = event.docs[type].folders.length > 0;
  const text = !expected
    ? `This event doesn't need ${type === "report" || type === "poster" ? "a " : ""}${docLabel(type).toLowerCase()}.`
    : folderExists
      ? `The event's folder in ${folder} ${type === "photos" ? "has no photos or videos" : "is empty"}.`
      : `Nothing in ${folder} for this event yet.`;
  return <p className={`text-sm ${expected ? "text-fg-muted" : "text-fg-faint"}`}>{text}</p>;
}

// ------------------------------------------------------------ tasks

type TaskActionFn = (prev: FormState, formData: FormData) => Promise<FormState>;

/** One-off jobs for the event. Hidden from people who can't add any when there are none. */
function Tasks({ ctx, tasks }: { ctx: Ctx; tasks: Task[] }) {
  if (tasks.length === 0 && !ctx.editor) return null;
  const open = tasks.filter((t) => !t.doneAt).length;
  const action = taskAction.bind(null, ctx.event.slug);
  return (
    <Section id="tasks" title="Tasks" note={tasks.length > 0 ? `${open} open` : undefined}>
      <Card className="p-2 sm:p-3">
        {tasks.length === 0 ? (
          <p className="px-3 py-3 text-sm text-fg-muted">
            No tasks yet. Add jobs such as booking the hall or getting permission, with who does each and by when.
          </p>
        ) : (
          <ul className="divide-y divide-edge">
            {tasks.map((t) => (
              <TaskRow key={t.id} ctx={ctx} task={t} action={action} />
            ))}
          </ul>
        )}
        {ctx.editor && (
          <div className="m-1 mt-2 rounded-2xl border border-edge p-4">
            <AddTaskForm action={action} people={ctx.options} />
          </div>
        )}
      </Card>
    </Section>
  );
}

function TaskRow({ ctx, task: t, action }: { ctx: Ctx; task: Task; action: TaskActionFn }) {
  const done = t.doneAt !== null;
  const late = !done && t.due !== null && t.due < ctx.day ? daysBetween(t.due, ctx.day) : 0;
  const detail = done
    ? `Done${t.doneBy ? ` by ${ctx.nameOf(t.doneBy)}` : ""} on ${shortDate(t.doneAt!, ctx.day)}`
    : [t.assigneeId ? ctx.nameOf(t.assigneeId) : "Nobody yet", dueText(t.due, late, ctx.day)].filter(Boolean).join(" · ");
  const canTick = ctx.editor || t.assigneeId === ctx.userId;
  return (
    <li className="flex items-center gap-2 py-1.5 pl-0.5 pr-1">
      {canTick ? (
        <TaskToggle action={action} id={t.id} done={done} late={late > 0} title={t.title} />
      ) : (
        <span className="grid size-10 shrink-0 place-items-center">
          <TaskMark done={done} late={late > 0} />
        </span>
      )}
      <div className="min-w-0 flex-1 py-1">
        <p className={`break-words text-sm ${done ? "text-fg-faint line-through" : "font-medium text-fg"}`}>{t.title}</p>
        <p className={`break-words text-xs ${late > 0 ? "font-medium text-flame-400" : "text-fg-faint"}`}>{detail}</p>
      </div>
      {ctx.editor && <TaskRemove action={action} id={t.id} title={t.title} />}
    </li>
  );
}

// ------------------------------------------------------------ media (snapshot)

/** Without Drive previews: the counts as big numerals, and how to get the photos. */
function MediaFigures({ event }: { event: PortalEvent }) {
  const [size, unit] = formatBytes(event.mediaBytes).split(" ");
  return (
    <Card className="p-5 sm:p-6">
      <dl className="grid grid-cols-3 gap-3 text-center">
        <Figure label="Photos" value={formatNumber(event.photos)} />
        <Figure label="Videos" value={formatNumber(event.videos)} />
        <Figure label="Size" value={size} unit={unit} />
      </dl>
      <div className="mt-6">
        <SnapshotNote what="photo previews" />
      </div>
    </Card>
  );
}

function Figure({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="mt-1 text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</dt>
      <dd className="tabular font-display text-4xl font-bold leading-none text-fg sm:text-6xl">
        {value}
        {unit && <span className="ml-1 text-xl text-fg-muted sm:text-2xl">{unit}</span>}
      </dd>
    </div>
  );
}

// ------------------------------------------------------------ loading

function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse bg-surface-2 ${className}`} />;
}

function DetailSkeleton() {
  return (
    <div aria-busy>
      <PageHeader
        back={BACK}
        title={
          <>
            <span className="sr-only">Loading event</span>
            <span aria-hidden className="block h-10 w-72 max-w-full animate-pulse rounded-2xl bg-surface-2 sm:h-14" />
          </>
        }
        description={<span aria-hidden className="block h-4 w-56 max-w-full animate-pulse rounded-full bg-surface-2" />}
      />
      <Bone className="h-80 rounded-[var(--radius-card)] lg:h-56" />
      <Bone className="mb-3 mt-10 h-6 w-32 rounded-full" />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Bone key={i} className="h-40 rounded-[var(--radius-card)]" />
        ))}
      </div>
    </div>
  );
}
