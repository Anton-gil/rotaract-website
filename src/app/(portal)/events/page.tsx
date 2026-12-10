import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CLUB } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { eventWhen, getPortal, type PortalEvent } from "@/lib/portal";
import { formatDate, formatMonth, plural } from "@/lib/format";
import { can } from "@/lib/roles";
import {
  ArrowIcon,
  cardClass,
  docLabel,
  DocStrip,
  EmptyState,
  EventStatus,
  LinkButton,
  PageHeader,
  PillTabs,
  Scoreline,
  TEXT_LINK,
} from "@/components/ui";

export const metadata: Metadata = { title: "Events" };

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export default function EventsPage(props: PageProps<"/events">) {
  return (
    <>
      <PageHeader
        eyebrow={`Academic year ${CLUB.year}`}
        title="Events"
        description="Every event this year, and whether its report, poster, attendance, feedback, photos and bills are on Drive."
        actions={
          <Suspense fallback={null}>
            <NewEventButton />
          </Suspense>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <EventList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/** For the President, the Vice President, the Secretary and the System admin. */
async function NewEventButton() {
  const user = await requireUser();
  return can(user.role, "events") ? <LinkButton href="/events/new">New event</LinkButton> : null;
}

const STATUSES = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "complete", label: "Complete" },
] as const;

type Status = (typeof STATUSES)[number]["key"];

/** "2026-07" from the event date, else its earliest file; null when it has neither. */
const monthOf = (e: PortalEvent) => eventWhen(e)?.slice(0, 7) ?? null;

const hasStatus = (e: PortalEvent, status: Status) =>
  status === "all" || (status === "complete" ? e.complete : !e.complete);

/** "July 2026" */
function monthName(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}

function eventsHref(status: Status, month: string | null) {
  const query = new URLSearchParams();
  if (month) query.set("month", month);
  if (status !== "all") query.set("show", status);
  const q = query.toString();
  return q ? `/events?${q}` : "/events";
}

async function EventList({ searchParams }: { searchParams: PageProps<"/events">["searchParams"] }) {
  const { show, month: monthParam } = await searchParams;
  const status = STATUSES.find((s) => s.key === show)?.key ?? "all";
  const { events } = await getPortal();

  const months = [...new Set(events.map(monthOf).filter((m): m is string => m !== null))].sort();
  const month = typeof monthParam === "string" && months.includes(monthParam) ? monthParam : null;

  // Each filter counts within the other, so a number always matches the cards you get by pressing it.
  const inMonth = month ? events.filter((e) => monthOf(e) === month) : events;
  const withStatus = events.filter((e) => hasStatus(e, status));
  const shown = inMonth.filter((e) => hasStatus(e, status));

  return (
    <>
      <MonthPicker
        months={months.map((m) => ({ key: m, count: withStatus.filter((e) => monthOf(e) === m).length }))}
        total={withStatus.length}
        active={month}
        status={status}
      />
      <div className="mb-6">
        <PillTabs
          label="Filter events by status"
          items={STATUSES.map((s) => ({
            href: eventsHref(s.key, month),
            label: s.label,
            count: inMonth.filter((e) => hasStatus(e, s.key)).length,
            active: s.key === status,
          }))}
        />
      </div>

      {shown.length === 0 ? (
        <NoEvents status={status} month={month} />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map((e) => (
            <li key={e.slug} className="flex min-w-0">
              <EventCard event={e} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * A row of tall round columns, like the day picker in a sports app: the month
 * on top and the number of events in a circle below. The chosen month is gold.
 */
function MonthPicker({
  months,
  total,
  active,
  status,
}: {
  months: { key: string; count: number }[];
  total: number;
  active: string | null;
  status: Status;
}) {
  const years = new Set(months.map((m) => m.key.slice(0, 4)));
  const noun = status === "all" ? "event" : `${status} event`;
  return (
    <nav aria-label="Filter events by month" className="scroll-row -mx-4 mb-5 scroll-px-4 px-4 sm:mx-0 sm:scroll-px-0 sm:px-0">
      <ul className="flex w-max gap-2">
        <MonthColumn
          href={eventsHref(status, null)}
          top="All"
          count={total}
          active={active === null}
          label={`All months: ${plural(total, noun)}`}
        />
        {months.map((m) => {
          const [y, n] = m.key.split("-").map(Number);
          return (
            <MonthColumn
              key={m.key}
              href={eventsHref(status, m.key)}
              top={years.size > 1 ? `${MONTH_SHORT[n - 1]} ’${String(y).slice(2)}` : MONTH_SHORT[n - 1]}
              count={m.count}
              active={active === m.key}
              label={`${monthName(m.key)}: ${plural(m.count, noun)}`}
            />
          );
        })}
      </ul>
    </nav>
  );
}

function MonthColumn({
  href,
  top,
  count,
  active,
  label,
}: {
  href: string;
  top: string;
  count: number;
  active: boolean;
  label: string;
}) {
  return (
    // On a fresh load, browsers that support it start the row scrolled to the chosen month.
    <li className={active ? "[scroll-initial-target:nearest]" : undefined}>
      <Link
        href={href}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={`flex w-[3.75rem] flex-col items-center gap-2 rounded-full border pb-1.5 pt-3.5 transition-colors ${
          active
            ? "border-gold-400 bg-gold-400 text-on-gold"
            : "border-edge bg-surface text-fg-muted hover:border-edge-strong hover:text-fg"
        }`}
      >
        <span className="whitespace-nowrap text-sm font-semibold">{top}</span>
        <span
          className={`tabular grid size-11 place-items-center rounded-full font-display text-xl font-bold ${
            active ? "bg-on-gold text-gold-300" : count > 0 ? "bg-surface-2 text-fg" : "bg-surface-2 text-fg-faint"
          }`}
        >
          {count}
        </span>
      </Link>
    </li>
  );
}

/** An event as a score card: name, filed against missing, the six marks, and what is still owed. */
function EventCard({ event: e }: { event: PortalEvent }) {
  const filed = e.expects.filter((k) => e.present.includes(k)).length;
  const missing = e.missing.length;
  return (
    <Link
      href={`/events/${e.slug}`}
      className={`${cardClass()} flex min-w-0 flex-1 flex-col p-5 transition-colors hover:border-gold-400 sm:p-6`}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-fg-faint">{cardDate(e)}</p>
        <EventStatus missing={missing} />
      </div>
      <h2 className="mt-3 break-words font-display text-3xl font-bold uppercase leading-none text-fg">{e.name}</h2>
      {e.tagline && <p className="mt-2 truncate text-sm text-fg-muted">{e.tagline}</p>}

      <div className="mt-auto pt-6">
        <Scoreline filed={filed} missing={missing} middle={<MonthSlot month={monthOf(e)} />} />
        <div className="mt-6">
          <DocStrip present={e.present} expects={e.expects} waiting={e.waiting} />
        </div>
        <div className="mt-6 flex items-center gap-3 rounded-full bg-surface-2 py-1.5 pl-4 pr-1.5">
          <p
            className={`min-w-0 flex-1 truncate text-sm ${missing > 0 ? "font-medium text-flame-400" : "font-semibold text-gold-300"}`}
          >
            {missing > 0 ? `Missing: ${e.missing.map(docLabel).join(", ")}` : "All documents filed"}
          </p>
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full border border-edge-strong bg-surface text-fg"
          >
            <ArrowIcon />
          </span>
        </div>
      </div>
    </Link>
  );
}

/** "Event 07 · 12 Jul 2026", "Jul 2026" from the files, or "No date yet". */
function cardDate(e: PortalEvent): string {
  const number = e.record?.number ? `Event ${String(e.record.number).padStart(2, "0")}` : null;
  const when = e.date ? formatDate(e.date) : e.firstDate ? formatMonth(e.firstDate) : "No date yet";
  return [number, when].filter(Boolean).join(" · ");
}

/** The scoreline's middle slot, like a match clock: "JUL / 2026". */
function MonthSlot({ month }: { month: string | null }) {
  if (!month) return <span className="block py-1 text-fg-faint">No date</span>;
  const [y, m] = month.split("-").map(Number);
  return (
    <span className="block">
      <span className="block font-display text-xl font-bold uppercase leading-none text-fg">{MONTH_SHORT[m - 1]}</span>
      <span className="mt-0.5 block">{y}</span>
    </span>
  );
}

function NoEvents({ status, month }: { status: Status; month: string | null }) {
  const where = month ? ` in ${monthName(month)}` : "";
  const title =
    status === "complete" ? `No complete events${where}` : status === "open" ? `No open events${where}` : `No events${where}`;
  const text =
    status === "complete"
      ? "An event counts as complete once every document it needs is on Drive."
      : status === "open"
        ? `Every event${where} has the documents it needs on Drive.`
        : "Event folders on the club Drive, and events added here, show up on this page.";
  return (
    <EmptyState title={title}>
      <p>{text}</p>
      {month && (
        <p className="mt-3">
          <Link href={eventsHref(status, null)} className={TEXT_LINK}>
            Show every month
          </Link>
        </p>
      )}
    </EmptyState>
  );
}

function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse bg-surface-2 ${className}`} />;
}

function ListSkeleton() {
  return (
    <div aria-busy>
      <div className="mb-5 flex gap-2 overflow-hidden">
        {Array.from({ length: 7 }, (_, i) => (
          <Bone key={i} className="h-[5.75rem] w-[3.75rem] shrink-0 rounded-full" />
        ))}
      </div>
      <Bone className="mb-6 h-9 w-64 max-w-full rounded-full" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Bone key={i} className="h-[23rem] rounded-[var(--radius-card)]" />
        ))}
      </div>
    </div>
  );
}
