import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AVENUES, CLUB } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { canEditEvent, docKey } from "@/lib/events";
import { formatTime, listJoin } from "@/lib/format";
import { displayName, listPeople, type Person } from "@/lib/people";
import { eventWhen, getPortal, type PortalEvent } from "@/lib/portal";
import { toReportInput, type Preparer } from "@/lib/report/draft";
import { canEditReport, getReportDraft } from "@/lib/reports";
import { ROLES } from "@/lib/roles";
import { cleanName } from "@/lib/uploads";
import { Card, PageHeader } from "@/components/ui";
import { ReportEditor } from "./report-editor";
import { PreviewSkeleton, ReportPreview } from "./report-preview";

export const metadata: Metadata = { title: "Report" };

export default function ReportPage(props: PageProps<"/events/[slug]/report">) {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <Report params={props.params} />
    </Suspense>
  );
}

async function Report({ params }: { params: PageProps<"/events/[slug]/report">["params"] }) {
  const { slug } = await params;
  const [user, portal, people, draft] = await Promise.all([requireUser(), getPortal(), listPeople(), getReportDraft(slug)]);
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) notFound();
  const layer = portal.layer;
  const canEdit = canEditReport(user, slug, layer);

  // Chairperson first, then co-chairs, as on the event page. Anyone no longer in the portal is left out.
  const byId = new Map(people.map((p) => [p.id, p]));
  const chairs = (layer.chairs.get(slug) ?? []).flatMap((id) => {
    const p = byId.get(id);
    return p ? [printedName(p)] : [];
  });
  const r = event.record;
  const details = [
    { label: "Event no", value: r?.number ? String(r.number).padStart(2, "0") : "" },
    { label: "Date", value: event.date ? longDate(event.date) : "" },
    { label: "Time", value: formatTime(r?.time) ?? "" },
    { label: "Venue", value: r?.venue?.trim() ?? "" },
    { label: "Avenue", value: AVENUES.find((a) => a.key === r?.avenue)?.label ?? "" },
    { label: "Chairpersons", value: listJoin(chairs) },
  ].filter((d) => d.value);

  // Who can be named under "Prepared by": everyone in the portal, and whoever already is.
  const preparers: Preparer[] = people
    .filter((p) => p.active || p.id === draft?.preparedBy)
    .map((p) => ({
      id: p.id,
      name: displayName(p),
      printed: printedName(p),
      position: p.position?.trim() || ROLES[p.role].label,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // The person the report is given to, else whoever is writing.
  const assignee = layer.plans.get(docKey(slug, "report"))?.assigneeId;
  const defaultPreparer = assignee && preparers.some((p) => p.id === assignee) ? assignee : user.id;

  const eventDefaults = { name: event.name, tagline: event.tagline ?? "", sdgs: [...(r?.sdgs ?? [])].sort((a, b) => a - b) };
  const year = fullYear(CLUB.year);
  const file = fileName(event);

  return (
    <>
      <PageHeader
        back={{ href: `/events/${slug}`, label: event.name }}
        eyebrow={event.name}
        title="Report"
        description={
          canEdit
            ? "Write the report here. It saves as you go, and the PDF shows it exactly as it will be filed."
            : "The report as it stands. This event's chairpersons, the person the report is given to, the President and the Secretary can edit it."
        }
      />
      {canEdit ? (
        <ReportEditor
          slug={slug}
          fileName={file}
          event={eventDefaults}
          details={details}
          year={year}
          people={preparers}
          draft={draft}
          defaultPreparer={defaultPreparer}
          viewerName={user.displayName}
          editEventHref={canEditEvent(user, slug, layer) ? `/events/${slug}/edit` : null}
        />
      ) : (
        <div className="space-y-4">
          {!draft && (
            <Card className="p-5 sm:p-6">
              <p className="text-sm text-fg-muted">Nobody has started writing this report yet. Below is its cover and event details.</p>
            </Card>
          )}
          <ReportPreview
            fileName={file}
            input={toReportInput({
              cover: {
                title: draft?.title ?? eventDefaults.name,
                subtitle: draft?.subtitle ?? eventDefaults.tagline,
                preparedBy: draft?.preparedBy ?? null,
                sdgs: draft?.sdgs ?? eventDefaults.sdgs,
              },
              eventName: event.name,
              preparer: preparers.find((p) => p.id === draft?.preparedBy),
              year,
              details,
              sections: draft?.sections ?? [],
            })}
          />
        </div>
      )}
    </>
  );
}

/** "Rtr. Nikita N" for members; faculty without the "Rtr.". */
function printedName(p: Person): string {
  return p.role === "faculty" ? displayName(p) : `Rtr. ${displayName(p)}`;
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

function ReportSkeleton() {
  return (
    <div aria-busy>
      <PageHeader title="Report" />
      <PreviewSkeleton />
    </div>
  );
}
