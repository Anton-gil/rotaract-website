import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CLUB, DOC_TYPES, type DocType } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { listTasks } from "@/lib/events";
import { listPeople } from "@/lib/people";
import { getPortal, type Attention, type Portal, type PortalEvent } from "@/lib/portal";
import { formatBytes, formatDate, formatMonth, formatNumber, listJoin, plural, today } from "@/lib/format";
import { workFor, type WorkItem } from "@/lib/work";
import {
  ArrowIcon,
  Card,
  DocMark,
  EmptyState,
  EventStatus,
  FileRow,
  IconButton,
  LinkButton,
  PageHeader,
  RingAvatar,
  Scoreline,
  Section,
  SnapshotNote,
  TEXT_LINK,
  docState,
} from "@/components/ui";

/** "2026-27" → "2026–27" */
const YEAR = CLUB.year.replace("-", "–");

export default function OverviewPage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const portal = await getPortal();
  const { events, totals, attention } = portal;
  if (portal.data.source === "empty") {
    return (
      <>
        <PageHeader eyebrow={`Academic year ${YEAR}`} title="Event documents" />
        <EmptyState title="No Drive data yet">
          Add the inventory CSV to <code>data/snapshot/drive-inventory.csv</code> or connect Google Drive on the{" "}
          <Link href="/setup" className={TEXT_LINK}>
            Setup
          </Link>{" "}
          page.
        </EmptyState>
      </>
    );
  }
  const noReport = events.filter((e) => e.missing.includes("report"));
  const user = await requireUser();
  const [people, tasks] = await Promise.all([listPeople(), listTasks({ assigneeId: user.id, open: true })]);
  const treasurers = people.filter((p) => p.active && p.role === "treasurer").map((p) => p.id);
  const work = workFor(user, portal, tasks, treasurers, today());

  return (
    <div className="space-y-12 sm:space-y-14">
      {/*
       * Phones: hero, scoreboard, featured card, events row.
       * sm–lg: the two cards sit side by side under the hero.
       * xl: hero | scoreboard, then events row | featured card.
       */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-x-10">
        <Hero events={events} complete={totals.complete} noReport={noReport} />
        <Scoreboard portal={portal} />
        <Featured portal={portal} noReport={noReport} />
        <EventsRow events={events} complete={totals.complete} />
      </div>

      <YourWork items={work} />

      <Ledger events={events} />

      <div className="grid grid-cols-1 gap-12 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-x-10">
        <div className="min-w-0 space-y-12">
          <AttentionList items={attention} />
          <Recent portal={portal} />
        </div>
        <div className="grid min-w-0 grid-cols-1 content-start gap-12 md:grid-cols-2 xl:grid-cols-1">
          <Health portal={portal} />
          <Storage portal={portal} />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ hero

function Hero({ events, complete, noReport }: { events: PortalEvent[]; complete: number; noReport: PortalEvent[] }) {
  return (
    <header className="mb-4 min-w-0 sm:col-span-2 xl:col-span-1 xl:mb-0 xl:self-center">
      <p className="text-sm font-medium text-fg-muted">Academic year {YEAR}</p>
      <h1 className="mt-3 font-display text-[3.6rem] font-bold uppercase leading-[0.86] tracking-tight sm:text-7xl xl:text-[5.5rem] 2xl:text-[6.5rem]">
        <span className="block text-fg">
          {complete} of {plural(events.length, "event")}
        </span>{" "}
        <span className="block text-gold-400">fully filed</span>
      </h1>
      <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-fg-muted">
        {noReport.length > 0
          ? `Reports are missing for ${listJoin(noReport.map((e) => e.name))}.`
          : "Every event report is filed."}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <LinkButton href="#attention">See what&rsquo;s missing</LinkButton>
        <LinkButton href="/events" variant="secondary">
          Browse events
        </LinkButton>
      </div>
    </header>
  );
}

/** Filed against missing for every document the events need, set like a match score. */
function Scoreboard({ portal }: { portal: Portal }) {
  const { totals, events } = portal;
  return (
    <Card className="flex min-w-0 flex-col p-5 sm:p-6">
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg">Documents, all events</h2>
        <p className="tabular shrink-0 text-xs text-fg-faint">{formatNumber(totals.expected)} needed</p>
      </div>
      <Scoreline
        size="lg"
        filed={totals.filed}
        missing={totals.expected - totals.filed}
        middle={
          <span className="block">
            <span className="tabular block font-display text-2xl font-bold leading-none text-fg">{events.length}</span>
            <span className="mt-0.5 block">{events.length === 1 ? "event" : "events"}</span>
          </span>
        }
      />
      <div className="mt-auto pt-6">
        <div className="flex items-center gap-3 rounded-full bg-surface-2 py-1.5 pl-4 pr-1.5">
          <p className="min-w-0 flex-1 truncate text-sm text-fg-muted">Documents by event</p>
          <IconButton href="#ledger" label="Go to documents by event" className="size-9">
            <ArrowIcon />
          </IconButton>
        </div>
      </div>
    </Card>
  );
}

/** The one gold card: what to do first. Missing reports, else the events still owed documents. */
function Featured({ portal, noReport }: { portal: Portal; noReport: PortalEvent[] }) {
  const { attention, events } = portal;
  const detailFor = (slug: string) => attention.find((a) => a.key === `missing-${slug}`)?.detail;
  const reports = noReport.length > 0;
  const items: { title: string; href: string; detail?: string }[] = reports
    ? noReport.map((e) => ({ title: e.name, href: `/events/${e.slug}`, detail: detailFor(e.slug) }))
    : attention.filter((a) => a.severity !== "low").map((a) => ({ title: a.title, href: a.href, detail: a.detail }));
  const shown = items.slice(0, 3);
  const first = items[0];

  return (
    <Card tone="gold" className="flex min-w-0 flex-col p-5 sm:p-6 xl:col-start-2 xl:row-start-2">
      <div className="flex items-center justify-between gap-3 text-sm font-semibold">
        <h2>{first ? (reports ? "Reports missing" : "Documents to file") : "Every document filed"}</h2>
        {reports && (
          <p className="inline-flex shrink-0 items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-flame-600" />
            Urgent
          </p>
        )}
      </div>

      {first ? (
        <>
          <ul className="mt-3 space-y-1.5">
            {shown.map((i) => (
              <li key={i.href}>
                <Link
                  href={i.href}
                  className="break-words font-display text-[1.75rem] font-bold uppercase leading-[1.02] underline-offset-4 hover:underline"
                >
                  {i.title}
                </Link>
              </li>
            ))}
          </ul>
          {items.length > shown.length && (
            <p className="mt-2 text-sm font-medium text-on-gold/75">and {items.length - shown.length} more</p>
          )}
          <div className="mt-auto pt-6">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Start with {first.title}</p>
                {first.detail && <p className="mt-0.5 break-words text-xs leading-snug text-on-gold/75">{first.detail}</p>}
              </div>
              <IconButton tone="onGold" href={first.href} label={`Open ${first.title}`}>
                <ArrowIcon />
              </IconButton>
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 font-display text-[1.75rem] font-bold uppercase leading-[1.02]">
            All {plural(events.length, "event")}
          </p>
          <div className="mt-auto flex items-center gap-3 pt-6">
            <p className="min-w-0 flex-1 text-sm">Every event has the documents it needs.</p>
            <IconButton tone="onGold" href="/events" label="Browse events">
              <ArrowIcon />
            </IconButton>
          </div>
        </>
      )}
    </Card>
  );
}

/** "Kizuna – Beyond Borders" → "Kizuna", for the short names under the circles. */
function shortName(name: string) {
  return name.split(" – ")[0];
}

/** One circle per event, like a row of players: filed count inside, a full gold ring when complete. */
function EventsRow({ events, complete }: { events: PortalEvent[]; complete: number }) {
  return (
    <Section
      title="Events"
      note={`${complete} complete`}
      action={
        <Link href="/events" className={TEXT_LINK}>
          View all
        </Link>
      }
      className="mt-6 min-w-0 sm:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-2 xl:mt-0 xl:self-end"
    >
      <div className="scroll-row -mx-4 px-4 sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-1.5 py-1">
          {events.map((e) => {
            const need = e.expects.length;
            const filed = need - e.missing.length;
            return (
              <li key={e.slug}>
                <RingAvatar href={`/events/${e.slug}`} name={shortName(e.name)} active={e.complete}>
                  <span className={`relative flex flex-col items-center normal-case leading-none ${e.complete ? "" : "text-fg"}`}>
                    <span aria-hidden className="tabular text-[1.65rem]">
                      {filed}
                    </span>
                    <span aria-hidden className="mt-0.5 font-sans text-[10px] font-medium text-fg-faint">
                      of {need}
                    </span>
                    <span className="sr-only">{`${filed} of ${need} documents filed: `}</span>
                  </span>
                </RingAvatar>
              </li>
            );
          })}
        </ul>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------ your work

const WORK_SHOWN = 6;

/**
 * What the signed-in person owes, has to fix or should review, most urgent
 * first. Late items are in flame; documents to review get the gold ring.
 */
function YourWork({ items }: { items: WorkItem[] }) {
  const shown = items.slice(0, WORK_SHOWN);
  const rest = items.slice(WORK_SHOWN);
  const late = items.filter((i) => i.late > 0).length;
  return (
    <Section
      id="your-work"
      title="Your work"
      note={items.length === 0 ? undefined : late > 0 ? `${plural(items.length, "item")}, ${late} late` : plural(items.length, "item")}
    >
      {items.length === 0 ? (
        <div className="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3.5">
          <DocMark state="filed" size="md" />
          <p className="min-w-0 text-sm text-fg-muted">
            Nothing on your list. Documents and tasks given to you, and documents to review, show up here.
          </p>
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {shown.map((i) => (
              <WorkRow key={i.key} item={i} />
            ))}
          </ul>
          {rest.length > 0 && (
            <details className="group mt-2">
              <summary className="cursor-pointer list-none px-1 py-3 text-sm [&::-webkit-details-marker]:hidden">
                <span className={`${TEXT_LINK} group-open:hidden`}>Show {rest.length} more</span>
                <span className={`${TEXT_LINK} hidden group-open:inline`}>Show fewer</span>
              </summary>
              <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {rest.map((i) => (
                  <WorkRow key={i.key} item={i} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Section>
  );
}

/** Like an attention row: a mark in a dark circle, the title, what's due, and a round open button over the whole row. */
function WorkRow({ item }: { item: WorkItem }) {
  const urgent = item.late > 0 || item.kind === "changes";
  const mark =
    item.kind === "review" ? (
      <DocMark state="waiting" size="md" />
    ) : item.kind === "task" && !urgent ? (
      <span className="block size-5 rounded-full border-[1.5px] border-fg-faint" />
    ) : (
      <DocMark state="missing" size="md" />
    );
  const tone = urgent ? "font-medium text-flame-400" : item.kind === "review" ? "text-gold-300" : "text-fg-muted";
  return (
    <li className="relative flex min-w-0 items-center gap-3 rounded-2xl bg-surface-2 py-2.5 pl-2.5 pr-2.5 transition-colors hover:bg-surface-3">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-surface">
        {mark}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-fg">{item.title}</p>
        <p className={`break-words text-xs leading-snug ${tone}`}>{item.detail}</p>
      </div>
      <IconButton href={item.href} label={`Open ${item.title}`} className="size-9 after:absolute after:inset-0 after:rounded-2xl">
        <ArrowIcon />
      </IconButton>
    </li>
  );
}

// ------------------------------------------------------------ ledger

const TH = "border-b border-edge py-3 text-left text-xs font-medium text-fg-faint";
const TD = "py-3.5";

function compactCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function DocCell({ event, type, label }: { event: PortalEvent; type: DocType; label: string }) {
  const state = docState(type, event.present, event.expects, event.waiting);
  const count = event.docs[type].files.length;
  const files = count > 1 ? `, ${plural(count, "file")}` : "";
  const name = {
    filed: `${label} filed${files}`,
    waiting: `${label} filed${files}, waiting for review`,
    missing: event.changes.includes(type) ? `${label} sent back, changes asked` : `${label} missing`,
    na: `${label} not needed`,
  }[state];
  return (
    <td className={`${TD} px-3`}>
      <span className="inline-flex items-center gap-1.5">
        <DocMark state={state} size="md" label={name} />
        {(state === "filed" || state === "waiting") && count > 1 && (
          <span aria-hidden className="tabular text-xs text-fg-faint">
            {compactCount(count)}
          </span>
        )}
      </span>
    </td>
  );
}

function Ledger({ events }: { events: PortalEvent[] }) {
  return (
    <Section
      id="ledger"
      title="Documents by event"
      note={plural(events.length, "event")}
      action={
        <Link href="/events" className={TEXT_LINK}>
          View all
        </Link>
      }
    >
      <Card className="overflow-hidden">
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Which of the six documents each event has filed</caption>
            <thead>
              <tr>
                <th scope="col" className={`${TH} sticky left-0 z-10 bg-surface pl-5 pr-3 pt-4 sm:pl-6`}>
                  Event
                </th>
                {DOC_TYPES.map((d) => (
                  <th key={d.key} scope="col" className={`${TH} px-3 pt-4`}>
                    {d.label}
                  </th>
                ))}
                <th scope="col" className={`${TH} pl-3 pr-5 pt-4 text-right sm:pr-6`}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr+tr>*]:border-t [&>tr+tr>*]:border-edge">
              {events.map((e) => (
                <tr key={e.slug}>
                  <th scope="row" className={`${TD} sticky left-0 z-10 bg-surface pl-5 pr-3 text-left font-normal sm:pl-6`}>
                    <Link href={`/events/${e.slug}`} className="group block w-36 sm:w-52 xl:w-60">
                      <span className="block font-display text-[17px] font-semibold leading-tight text-fg underline-offset-2 group-hover:text-gold-300 group-hover:underline">
                        {e.name}
                      </span>
                      <span className="text-xs text-fg-faint">
                        {e.date ? formatDate(e.date) : e.firstDate ? formatMonth(e.firstDate) : "No date yet"}
                      </span>
                    </Link>
                  </th>
                  {DOC_TYPES.map((d) => (
                    <DocCell key={d.key} event={e} type={d.key} label={d.label} />
                  ))}
                  <td className={`${TD} whitespace-nowrap pl-3 pr-5 text-right sm:pr-6`}>
                    <EventStatus missing={e.missing.length} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 px-1 text-xs text-fg-faint">
        <span className="inline-flex items-center gap-1.5">
          <DocMark state="filed" size="sm" /> Filed, with the number of files when there is more than one
        </span>
        <span className="inline-flex items-center gap-1.5">
          <DocMark state="waiting" size="sm" /> Uploaded, waiting for review
        </span>
        <span className="inline-flex items-center gap-1.5">
          <DocMark state="missing" size="sm" /> Missing, or changes asked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <DocMark state="na" size="sm" /> Not needed for that event
        </span>
      </p>
    </Section>
  );
}

// ------------------------------------------------------------ attention

const SEVERITY: Record<Attention["severity"], { word: string; text: string; badge: ReactNode }> = {
  high: { word: "Urgent", text: "text-flame-400", badge: <span className="size-2.5 rounded-full bg-flame-600" /> },
  medium: {
    word: "To file",
    text: "text-fg-muted",
    badge: <span className="size-2.5 rounded-full border-[1.5px] border-flame-500" />,
  },
  low: { word: "Tidy up", text: "text-fg-faint", badge: <span className="size-2 rounded-full bg-fg-faint/70" /> },
};

/** A "Key plays in this game ↗" row. The round button's link covers the whole row. */
function AttentionRow({ item }: { item: Attention }) {
  const s = SEVERITY[item.severity];
  return (
    <li className="relative flex items-center gap-3 rounded-2xl bg-surface-2 py-2.5 pl-2.5 pr-2.5 transition-colors hover:bg-surface-3">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-surface">
        {s.badge}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-fg">{item.title}</p>
        <p className="break-words text-xs leading-snug text-fg-muted">
          <span className={`font-semibold ${s.text}`}>{s.word}</span> · {item.detail}
        </p>
      </div>
      <IconButton
        href={item.href}
        label={`Open ${item.title}`}
        className="size-9 after:absolute after:inset-0 after:rounded-2xl"
      >
        <ArrowIcon />
      </IconButton>
    </li>
  );
}

function AttentionList({ items }: { items: Attention[] }) {
  const shown = items.slice(0, 7);
  const rest = items.slice(7);
  return (
    <Section id="attention" title="What needs attention" note={plural(items.length, "item")}>
      {items.length === 0 ? (
        <EmptyState title="Nothing to follow up">
          Every event has its documents, and the Drive has no duplicate or empty folders.
        </EmptyState>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-2">
            {shown.map((a) => (
              <AttentionRow key={a.key} item={a} />
            ))}
          </ul>
          {rest.length > 0 && (
            <details className="group mt-2">
              <summary className="cursor-pointer list-none px-1 py-3 text-sm [&::-webkit-details-marker]:hidden">
                <span className={`${TEXT_LINK} group-open:hidden`}>Show {rest.length} more</span>
                <span className={`${TEXT_LINK} hidden group-open:inline`}>Show fewer</span>
              </summary>
              <ul className="grid grid-cols-1 gap-2">
                {rest.map((a) => (
                  <AttentionRow key={a.key} item={a} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Section>
  );
}

// ------------------------------------------------------------ recent files

function Recent({ portal }: { portal: Portal }) {
  return (
    <Section title="Recently updated" note="documents, newest first">
      <Card className="p-2 sm:p-3">
        {portal.recent.length === 0 ? (
          <p className="p-3 text-sm text-fg-muted">No documents with dates yet.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-0.5">
            {portal.recent.map((f) => (
              <li key={f.path} className="min-w-0">
                <FileRow item={f} showPath />
              </li>
            ))}
          </ul>
        )}
        {portal.data.source !== "live" && (
          <div className="mt-2">
            <SnapshotNote what="file links" />
          </div>
        )}
      </Card>
    </Section>
  );
}

// ------------------------------------------------------------ drive health and storage

function Row({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="min-w-0 break-words text-sm text-fg-muted">{label}</dt>
      <dd className="tabular shrink-0 text-sm font-semibold text-fg">{value}</dd>
    </div>
  );
}

function Health({ portal }: { portal: Portal }) {
  const { health } = portal;
  const figures = [
    {
      label: `Member-owned files in ${plural(health.memberAccounts, "account")}`,
      value: health.memberFiles,
      risk: health.memberFiles > 0,
    },
    { label: "“Copy of” files", value: health.copies, risk: false },
    { label: "HEIC photos", value: health.heic, risk: false },
    { label: "Empty folders", value: health.emptyFolders.length, risk: false },
  ];
  return (
    <Section title="Drive health">
      <Card className="p-5 sm:p-6">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-6">
          {figures.map((f) => (
            <div key={f.label} className="flex min-w-0 flex-col-reverse gap-1.5">
              <dt className="text-xs leading-snug text-fg-muted">{f.label}</dt>
              <dd
                className={`tabular font-display text-5xl font-bold leading-none ${f.risk ? "text-flame-500" : "text-fg"}`}
              >
                {formatNumber(f.value)}
              </dd>
            </div>
          ))}
        </dl>
        {health.memberFiles > 0 && (
          <p className="mt-6 rounded-2xl bg-surface-2 px-4 py-3 text-xs leading-relaxed text-fg-muted">
            Files in a member&rsquo;s own account go when their college account closes, unless ownership moves to the
            club account.
          </p>
        )}
        <dl className="mt-4">
          <Row label="Untitled items" value={formatNumber(health.untitled)} />
        </dl>
      </Card>
    </Section>
  );
}

function Storage({ portal }: { portal: Portal }) {
  const { totals, storage } = portal;
  const top = storage.slice(0, 4);
  const restBytes = storage.slice(4).reduce((s, f) => s + f.bytes, 0);
  const [value, unit] = formatBytes(totals.bytes).split(" ");
  return (
    <Section title="Storage">
      <Card className="p-5 sm:p-6">
        <p className="flex items-baseline gap-2">
          <span className="tabular font-display text-6xl font-bold leading-none text-fg">{value}</span>
          {unit && <span className="font-display text-2xl font-bold uppercase text-fg-muted">{unit}</span>}
        </p>
        <p className="mt-1.5 text-xs text-fg-faint">used in the club Drive</p>
        <dl className="mt-5 divide-y divide-edge border-y border-edge">
          <Row label="Videos, in every folder" value={formatBytes(totals.videoBytes)} />
        </dl>
        <h3 className="mt-5 text-xs font-medium text-fg-faint">Largest top-level folders</h3>
        <dl className="mt-1 divide-y divide-edge">
          {top.map((s) => (
            <Row key={s.name} label={s.name} value={formatBytes(s.bytes)} />
          ))}
          {restBytes > 0 && <Row label="Everything else" value={formatBytes(restBytes)} />}
        </dl>
      </Card>
    </Section>
  );
}

// ------------------------------------------------------------ loading

const PULSE = "animate-pulse bg-surface-2";

function OverviewSkeleton() {
  return (
    <div aria-busy className="space-y-12">
      <span className="sr-only">Loading the overview</span>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-x-10">
        <div className="mb-4 sm:col-span-2 xl:col-span-1 xl:mb-0 xl:self-center">
          <div className={`${PULSE} h-4 w-40 rounded-full`} />
          <div className={`${PULSE} mt-4 h-12 w-72 max-w-full rounded-2xl sm:h-16 sm:w-[26rem]`} />
          <div className={`${PULSE} mt-2 h-12 w-48 rounded-2xl sm:h-16 sm:w-72`} />
          <div className={`${PULSE} mt-5 h-4 w-full max-w-lg rounded-full`} />
          <div className="mt-6 flex gap-2">
            <div className={`${PULSE} h-10 w-40 rounded-full`} />
            <div className={`${PULSE} h-10 w-32 rounded-full`} />
          </div>
        </div>
        <div className={`${PULSE} h-60 rounded-[var(--radius-card)]`} />
        <div className={`${PULSE} h-60 rounded-[var(--radius-card)] xl:col-start-2 xl:row-start-2`} />
        <div className="mt-6 flex gap-1.5 overflow-hidden sm:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-2 xl:mt-0 xl:self-end">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={`${PULSE} size-[4.25rem] shrink-0 rounded-full`} />
          ))}
        </div>
      </div>
      <div className={`${PULSE} h-96 rounded-[var(--radius-card)]`} />
    </div>
  );
}
