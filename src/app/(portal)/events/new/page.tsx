import type { Metadata } from "next";
import { Suspense } from "react";
import { CLUB } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { displayName, listPeople } from "@/lib/people";
import { getPortal } from "@/lib/portal";
import { can } from "@/lib/roles";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { createEventAction } from "../actions";
import { EMPTY_EVENT, personOptions } from "../event-fields";
import { EventForm } from "../event-form";

export const metadata: Metadata = { title: "New event" };

export default function NewEventPage() {
  return (
    <>
      <PageHeader
        back={{ href: "/events", label: "All events" }}
        eyebrow={`Academic year ${CLUB.year.replace("-", "–")}`}
        title="New event"
        description="Add an event before it happens. It gets its own page straight away; its Drive folders are made when the first file is uploaded."
      />
      <Suspense fallback={<FormSkeleton />}>
        <NewEvent />
      </Suspense>
    </>
  );
}

async function NewEvent() {
  const user = await requireUser();
  if (!can(user.role, "events")) {
    return (
      <EmptyState title="Not for your role">
        The President, the Vice President and the Secretary add events. An event&rsquo;s chairpersons can edit it once it&rsquo;s added.
      </EmptyState>
    );
  }
  const [portal, people] = await Promise.all([getPortal(), listPeople()]);
  const numbers = [...portal.layer.records.values()].map((r) => r.number ?? 0);
  const next = Math.max(0, ...numbers) + 1;
  return (
    <EventForm
      action={createEventAction}
      initial={{ ...EMPTY_EVENT, number: String(next) }}
      people={personOptions(people, displayName)}
      submit="Add event"
      busy="Adding…"
      cancelHref="/events"
    />
  );
}

function FormSkeleton() {
  return (
    <div aria-busy className="space-y-6">
      <span className="sr-only">Loading the form</span>
      <Skeleton className="h-[30rem] rounded-[var(--radius-card)]" />
      <Skeleton className="h-40 rounded-[var(--radius-card)]" />
    </div>
  );
}
