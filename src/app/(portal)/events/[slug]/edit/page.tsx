import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DOC_TYPES } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { canEditEvent } from "@/lib/events";
import { displayName, listPeople } from "@/lib/people";
import { getPortal } from "@/lib/portal";
import { can } from "@/lib/roles";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { removeEventAction, updateEventAction } from "../../actions";
import { CHAIR_SEATS, personOptions, type EventFormValues } from "../../event-fields";
import { EventForm, RemoveEvent } from "../../event-form";

export const metadata: Metadata = { title: "Edit event" };

export default function EditEventPage(props: PageProps<"/events/[slug]/edit">) {
  return (
    <Suspense fallback={<EditSkeleton />}>
      <EditEvent params={props.params} />
    </Suspense>
  );
}

async function EditEvent({ params }: { params: PageProps<"/events/[slug]/edit">["params"] }) {
  const { slug } = await params;
  const [user, portal] = await Promise.all([requireUser(), getPortal()]);
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) notFound();
  const back = { href: `/events/${slug}`, label: event.name };

  if (!canEditEvent(user, slug, portal.layer)) {
    return (
      <>
        <PageHeader back={back} eyebrow="Edit event" title={event.name} />
        <EmptyState title="Not for your role">
          The President, the Vice President, the Secretary and this event&rsquo;s chairpersons can edit it.
        </EmptyState>
      </>
    );
  }

  const r = event.record;
  const chairs = portal.layer.chairs.get(slug) ?? [];
  const initial: EventFormValues = {
    name: event.name,
    tagline: event.tagline ?? "",
    number: r?.number ? String(r.number) : "",
    avenue: r?.avenue ?? "",
    date: r?.date ?? "",
    time: r?.time ?? "",
    venue: r?.venue ?? "",
    chairs: Array.from({ length: CHAIR_SEATS }, (_, seat) => (chairs[seat] ? String(chairs[seat]) : "")),
    sdgs: r?.sdgs ?? [],
  };
  const onDrive = DOC_TYPES.some((d) => event.docs[d.key].folders.length > 0) || event.working.length > 0;
  const removable = Boolean(r) && !onDrive && can(user.role, "events");

  return (
    <>
      <PageHeader
        back={back}
        eyebrow="Edit event"
        title={event.name}
        description={
          onDrive
            ? "Renaming is safe: the event keeps its Drive folders, which keep their names."
            : "This event has no files on Drive yet."
        }
      />
      <EventForm
        action={updateEventAction.bind(null, slug)}
        initial={initial}
        people={personOptions(await listPeople(), displayName)}
        submit="Save changes"
        busy="Saving…"
        cancelHref={`/events/${slug}`}
      />
      {removable && <RemoveEvent action={removeEventAction.bind(null, slug)} name={event.name} />}
    </>
  );
}

function EditSkeleton() {
  return (
    <div aria-busy>
      <span className="sr-only">Loading the event</span>
      <Skeleton className="mb-8 h-24 w-80 max-w-full" />
      <div className="space-y-6">
        <Skeleton className="h-[30rem] rounded-[var(--radius-card)]" />
        <Skeleton className="h-40 rounded-[var(--radius-card)]" />
      </div>
    </div>
  );
}
