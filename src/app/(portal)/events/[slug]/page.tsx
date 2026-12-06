import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { DOC_TYPES, NEWSLETTER_FOLDER, WORKING_FOLDER, type DocType } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { noBillsMark } from "@/lib/event-settings";
import { getPortal, type PortalEvent } from "@/lib/portal";
import { can } from "@/lib/roles";
import { formatBytes, formatDate, formatDuration, formatNumber, plural } from "@/lib/format";
import { acceptFor, permissionFor, uploadGate } from "@/lib/uploads";
import { BillsSwitch } from "@/components/bills-switch";
import { MediaGrid, type MediaItem } from "@/components/media-grid";
import { UploadButton } from "@/components/upload-button";
import { setNoBillsAction } from "./actions";
import {
  Card,
  docLabel,
  DocMark,
  docState,
  DocStrip,
  EventStatus,
  FileRow,
  PageHeader,
  Scoreline,
  Section,
  SnapshotNote,
  TEXT_LINK,
  type DocState,
} from "@/components/ui";

const MEDIA_PREVIEW = 24;
const BACK = { href: "/events", label: "All events" };

export default function EventPage(props: PageProps<"/events/[slug]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <EventDetail params={props.params} />
    </Suspense>
  );
}

async function EventDetail({ params }: { params: PageProps<"/events/[slug]">["params"] }) {
  const { slug } = await params;
  const portal = await getPortal();
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) notFound();
  const live = portal.data.source === "live";
  const media = event.photos + event.videos;
  const photoFolder = event.docs.photos.folders[0];
  const planning = event.working.filter((f) => f.category !== "image" && f.category !== "video");
  const user = await requireUser();
  const bills = await billsFooter(event, can(user.role, "bills"));
  const gate = await uploadGate();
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
        title={event.name}
        description={[event.tagline, fileDates(event.firstDate, event.lastDate)].filter(Boolean).join(" · ")}
      />

      <div className="space-y-10">
        <Hero event={event} media={media} />

        <Section title="Documents">
          {!gate.open && can(user.role, "upload") && <p className="mb-3 text-xs text-fg-faint">{gate.reason}</p>}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {DOC_TYPES.map((d) => (
              <DocCard
                key={d.key}
                event={event}
                type={d.key}
                folder={d.folder}
                upload={uploadControl(d.key, d.label)}
                footer={d.key === "bills" ? bills : null}
              />
            ))}
          </div>
        </Section>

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

// ------------------------------------------------------------ hero

/**
 * The scoreboard at the top, like the "VS" header of a match: filed against
 * missing, the span of file dates in the middle, and the six marks. A complete
 * event gets the page's one gold card, with the scoreboard set in a dark inset.
 */
function Hero({ event, media }: { event: PortalEvent; media: number }) {
  const filed = event.expects.filter((k) => event.present.includes(k)).length;
  const gold = event.complete;
  const top = (
    <div className="flex items-center justify-between gap-3">
      <p className={`text-sm ${gold ? "font-medium text-on-gold/80" : "text-fg-muted"}`}>
        {plural(event.expects.length, "document")} needed
      </p>
      <EventStatus missing={event.missing.length} onGold={gold} />
    </div>
  );
  const board = (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-center lg:gap-10">
      <Scoreline
        size="lg"
        filed={filed}
        missing={event.missing.length}
        middle={<DateSlot first={event.firstDate} last={event.lastDate} />}
      />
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
function DateSlot({ first, last }: { first: string | null; last: string | null }) {
  if (!first) return <span className="block py-1 text-fg-faint">No files yet</span>;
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
      <span className="sr-only">{fileDates(first, last)}</span>
    </span>
  );
}

const STATE_WORD: Record<DocState, string> = { filed: "Filed", missing: "Missing", na: "Not needed" };
const STATE_TEXT: Record<DocState, string> = {
  filed: "font-semibold text-gold-300",
  missing: "font-semibold text-flame-400",
  na: "text-fg-faint",
};

/** The six marks, each one a link down to its document. */
function DocLinks({ event, media }: { event: PortalEvent; media: number }) {
  return (
    <div className="relative">
      <div aria-hidden>
        <DocStrip size="xl" present={event.present} expects={event.expects} />
      </div>
      <ul className="absolute inset-0 grid grid-cols-6 gap-1">
        {DOC_TYPES.map((d) => {
          const state = docState(d.key, event.present, event.expects);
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

function DocCard({
  event,
  type,
  folder,
  upload,
  footer,
}: {
  event: PortalEvent;
  type: DocType;
  folder: string;
  /** The Upload button (or a line saying who uploads this type). */
  upload?: ReactNode;
  /** Extra controls under the card's contents. */
  footer?: ReactNode;
}) {
  const slot = event.docs[type];
  const state = docState(type, event.present, event.expects);
  const count = slot.files.length;
  const latest = count > 1 ? slot.files.findIndex((f) => /updated|final/i.test(f.name)) : -1;
  return (
    <Card id={`doc-${type}`} tone={state === "missing" ? "alert" : "default"} className="scroll-mt-24 p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <DocMark state={state} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-2xl font-bold uppercase leading-none text-fg">{docLabel(type)}</h3>
          <p className="mt-1 truncate text-xs text-fg-faint">{count > 0 ? `${plural(count, "file")} in ${folder}` : folder}</p>
        </div>
        <span className={`shrink-0 text-sm ${STATE_TEXT[state]}`}>{STATE_WORD[state]}</span>
      </div>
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
      {upload && <div className="mt-4">{upload}</div>}
      {footer && <div className="mt-4">{footer}</div>}
    </Card>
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
