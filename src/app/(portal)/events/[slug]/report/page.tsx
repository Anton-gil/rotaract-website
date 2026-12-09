import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AVENUES, CLUB } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { formatTime, listJoin } from "@/lib/format";
import { displayName, listPeople } from "@/lib/people";
import { eventWhen, getPortal, type PortalEvent } from "@/lib/portal";
import { REPORT_SIZES, type ReportInput } from "@/lib/report/pdf";
import { sampleSections } from "@/lib/report/sample";
import { ROLES } from "@/lib/roles";
import { cleanName } from "@/lib/uploads";
import { Card, PageHeader } from "@/components/ui";
import { PreviewSkeleton, ReportPreview } from "./report-preview";

export const metadata: Metadata = { title: "Report" };

const DESCRIPTION =
  "A preview on the club's template, with this event's details and sample text. Writing the report comes next.";

export default function ReportPage(props: PageProps<"/events/[slug]/report">) {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <Report params={props.params} />
    </Suspense>
  );
}

async function Report({ params }: { params: PageProps<"/events/[slug]/report">["params"] }) {
  const { slug } = await params;
  const [user, portal, people] = await Promise.all([requireUser(), getPortal(), listPeople()]);
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) notFound();

  // Chairperson first, then co-chairs, as on the event page. Anyone no longer in the portal is left out.
  const names = new Map(people.map((p) => [p.id, displayName(p)]));
  const chairs = (portal.layer.chairs.get(slug) ?? []).flatMap((id) => {
    const name = names.get(id);
    return name ? [`Rtr. ${name}`] : [];
  });

  const r = event.record;
  const input: ReportInput = {
    title: event.name,
    subtitle: event.tagline ?? "",
    preparedBy: {
      name: `Rtr. ${user.displayName}`,
      position: user.position?.trim() || ROLES[user.role].label,
      year: fullYear(CLUB.year),
    },
    details: [
      { label: "Event no", value: r?.number ? String(r.number).padStart(2, "0") : "" },
      { label: "Date", value: event.date ? longDate(event.date) : "" },
      { label: "Time", value: formatTime(r?.time) ?? "" },
      { label: "Venue", value: r?.venue?.trim() ?? "" },
      { label: "Avenue", value: AVENUES.find((a) => a.key === r?.avenue)?.label ?? "" },
      { label: "Chairpersons", value: listJoin(chairs) },
    ].filter((d) => d.value),
    sdgs: r?.sdgs ?? [],
    sections: sampleSections(event.name),
  };

  return (
    <>
      <PageHeader
        back={{ href: `/events/${slug}`, label: event.name }}
        eyebrow={event.name}
        title="Report"
        description={DESCRIPTION}
      />
      <ReportPreview input={input} fileName={fileName(event)}>
        <HowItsSet />
      </ReportPreview>
    </>
  );
}

/** "2026-27" → "2026 - 2027", as the cover prints it. */
function fullYear(year: string): string {
  const [from, to] = year.split("-");
  if (!to) return year;
  return `${from} - ${to.length === 2 ? `${from.slice(0, 2)}${to}` : to}`;
}

/** "2026-10-15" → "15 October 2026" */
function longDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso.slice(0, 10)}T00:00:00Z`),
  );
}

/**
 * "2026-11-05 Pattasu - Report.pdf", the way uploads name a report (see
 * nameFiles in lib/uploads.ts): dated by the event date, else the event's
 * earliest file. With neither, just "Pattasu - Report.pdf".
 */
function fileName(event: PortalEvent): string {
  const when = eventWhen(event) ?? "";
  const date = /^\d{4}-\d{2}-\d{2}/.test(when) ? `${when.slice(0, 10)} ` : "";
  const name = [...cleanName(event.name)].slice(0, 80).join("").trimEnd() || "Event";
  return `${date}${name} - Report.pdf`;
}

/** The type rules the PDF follows, as plain rows. */
function HowItsSet() {
  const rows = [
    { label: "Font", value: "Poppins" },
    { label: "Body", value: `${REPORT_SIZES.body} pt` },
    { label: "Subheadings", value: `${REPORT_SIZES.subheading} pt` },
    { label: "Section headings", value: `${REPORT_SIZES.heading} pt` },
    { label: "Title", value: `Up to ${REPORT_SIZES.title} pt` },
  ];
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-sm font-semibold text-fg">How it&rsquo;s set</h2>
      <dl className="mt-2 divide-y divide-edge text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-fg-muted">{row.label}</dt>
            <dd className="tabular text-fg">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-fg-faint">
        The event details are this event&rsquo;s own. The sections are sample text for now.
      </p>
    </Card>
  );
}

function ReportSkeleton() {
  return (
    <div aria-busy>
      <PageHeader
        eyebrow={<span aria-hidden className="inline-block h-3.5 w-40 max-w-full animate-pulse rounded-full bg-surface-2 align-middle" />}
        title="Report"
        description={DESCRIPTION}
      />
      <span className="sr-only">Loading the report</span>
      <PreviewSkeleton>
        <HowItsSet />
      </PreviewSkeleton>
    </div>
  );
}
